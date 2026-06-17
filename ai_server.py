#!/usr/bin/env python3
"""AI Bridge Server - Interactive Fiction Content Generator.
Listens on http://localhost:8765
POST /generate  →  generates content via g4f (direct) or queues for later processing
GET /status/<id> →  checks if queued request is done
"""

import json, os, time, uuid, logging, sys, io, threading
from flask import Flask, request, jsonify, send_from_directory
from pathlib import Path

from app.parser_choices import parse_choice_line, parse_single_effect
from app.parser_status import _validate_intimacy, _parse_status_updates, _extract_from_narrative
from app.utils import _safe_json
from app.prompts import get_mode, list_modes
from app.routes_film import register as register_film
from app.errors import AppError, ConfigError, AIError, InputError
from server.routes.static_routes import register as register_static
_parse_choice_line = parse_choice_line
_parse_single_effect = parse_single_effect

if sys.stdout and hasattr(sys.stdout, 'buffer'):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
logging.basicConfig(level=logging.INFO, format='[Bridge] %(message)s')

import re

def _safe_int(val, default=0):
    """Safely convert value to int. Handles AI garbage like '2（初步信任）' → 2."""
    try:
        if isinstance(val, str):
            m = re.match(r'^(-?\d+)', val)
            return int(m.group(1)) if m else default
        return int(val)
    except (ValueError, TypeError):
        return default


BASE = Path(__file__).parent / '.workbuddy'
QUEUE_DIR = BASE / 'ai_queue'
RESP_DIR = BASE / 'ai_responses'
QUEUE_DIR.mkdir(parents=True, exist_ok=True)
RESP_DIR.mkdir(parents=True, exist_ok=True)

app = Flask(__name__)

# Path resolution: support both dev mode and PyInstaller bundled mode
def _get_root():
    """Get the application root directory (writable, for marker files etc.)"""
    if getattr(sys, 'frozen', False):
        import tempfile
        root = os.path.join(tempfile.gettempdir(), 'destiny-book')
        os.makedirs(root, exist_ok=True)
        return root
    return os.path.dirname(os.path.abspath(__file__))

def _get_html_path():
    """Get the path to interactive-fiction.html"""
    if getattr(sys, 'frozen', False):
        return os.path.join(sys._MEIPASS, 'interactive-fiction.html')
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), 'interactive-fiction.html')

ROOT = _get_root()
HTML_PATH = _get_html_path()

# Heartbeat tracking: if browser doesn't ping for 30s, auto-shutdown
last_heartbeat = time.time()

# CORS support for file:// origins
@app.after_request
def add_cors(response):
    response.headers['Access-Control-Allow-Origin'] = '*'
    response.headers['Access-Control-Allow-Headers'] = 'Content-Type'
    response.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    return response

# Unified error handler — return structured JSON for all app errors
@app.errorhandler(AppError)
def handle_app_error(error):
    return error.get_response()

@app.errorhandler(404)
def handle_404(e):
    return jsonify({'ok': False, 'code': 'NOT_FOUND', 'error': '端点不存在'}), 404

# ── Rate limiter (simple in-memory, per-IP) ──
_rate_limits = {}
_RATE_LIMITS = {
    '/story': (10, 60),
    '/story-stream': (10, 60),
    '/import-film': (3, 60),
    '/import-settings': (5, 60),
    '/generate': (20, 60),
    '/generate-beats': (5, 60),
    '/generate-setting': (5, 60),
    '/transform-setting': (5, 60),
    '/evaluate-choice': (30, 60),
}

@app.before_request
def check_rate_limit():
    import time as _time
    path = request.path
    limit = _RATE_LIMITS.get(path)
    if not limit:
        return
    max_calls, window = limit
    ip = request.remote_addr or '127.0.0.1'
    key = f'{ip}:{path}'
    now = _time.time()
    entry = _rate_limits.get(key)
    if entry and now - entry['start'] < window:
        entry['count'] += 1
        if entry['count'] > max_calls:
            return jsonify({'ok': False, 'code': 'RATE_LIMITED', 'error': f'请求过于频繁，请{window}秒后重试'}), 429
    else:
        _rate_limits[key] = {'start': now, 'count': 1}

@app.errorhandler(500)
def handle_500(e):
    return jsonify({'ok': False, 'code': 'INTERNAL_ERROR', 'error': '服务器内部错误，请重试'}), 500
    return response

PROMPTS = {
    'w-desc': (
        "【唯一性要求：#REQ_{unique}】必须生成与之前任何版本完全不同的内容。\n\n"
        "为「{genre}」题材创作一个独特的世界观概述（200-350字）。\n"
        "世界名称：{world_name}\n已有设定：\n{existing}\n\n"
        "如果题材是组合词（如「丧尸末世+异能」），必须将多个元素深度融合。\n"
        "有画面感、逻辑自洽。直接输出概述，不要前缀。"
    ),
    'w-era': (
        "【唯一性：#REQ_{unique}】输出必须与之前不同。\n\n"
        "根据「{genre}」题材和以下世界观，确定时代背景（40-80字）。\n"
        "世界观：{world_desc}\n已有设定：\n{existing}\n"
        "结合题材特点，直接输出。"
    ),
    'w-locations': (
        "【唯一性：#REQ_{unique}】输出必须与之前不同。\n\n"
        "根据「{genre}」题材和以下设定，设计4-6个核心地点。\n"
        "世界观：{world_desc}\n时代：{era}\n已有设定：\n{existing}\n"
        "格式：地名——简短描述。体现题材特色，有层次感。直接输出。"
    ),
    'w-factions-bulk': (
        "【唯一性：#REQ_{unique}】输出必须与之前不同。\n\n"
        "根据「{genre}」题材设计4-6个势力。不要开场白。每行一个：\n"
        "势力名（立场）：简介\n\n"
        "题材：{genre}\n世界观：{world_desc}\n已有设定：{existing}\n"
        "势力要贴合题材，包含正反中立。直接输出，不加编号或markdown。"
    ),
    'w-power-system': (
        "【唯一性：#REQ_{unique}】输出必须与之前不同。\n\n"
        "根据「{genre}」题材和以下设定，设计能力等级体系（100-200字）。\n"
        "世界观：{world_desc}\n势力：{factions}\n已有设定：\n{existing}\n"
        "等级命名贴合题材，从低到高排列。直接输出。"
    ),
    'c-name': (
        "【冒险类型】{genre}\n【性别】{sex}\n【年龄】{age}岁\n【世界观】{world_desc}\n"
        "请为这个世界的主角生成12-15个候选姓名（2-4个汉字）。要求：\n"
        "1. 名字风格必须与{genre}题材和{world_desc}世界观深度契合\n"
        "2. 符合{sex}性、{age}岁左右的人物设定\n"
        "3. 名字要有意境和辨识度，不能是烂大街的网文名\n"
        "4. 每个名字占一行，不加编号和解释，纯名字列表即可"
    ),
    'c-personality': (
        "【冒险类型】{genre}\n【姓名】{name}\n【世界观】{world_desc}\n"
        "请用80-120字描述主角性格。要有层次感，贴合类型。直接输出。"
    ),
    'c-one-line': (
        "【冒险类型】{genre}\n【姓名】{name}\n【性格】{personality}\n"
        "用一句话（30-50字）概括这个主角，要有命运感。直接输出。"
    ),
    'c-appearance': (
        "【冒险类型】{genre}\n【姓名】{name}\n【性格】{personality}\n【世界观】{world_desc}\n"
        "用60-100字描述主角外貌：身材、发色、眼睛、标志特征。直接输出。"
    ),
    'c-background': (
        "【冒险类型】{genre}\n【姓名】{name}\n【性格】{personality}\n【世界观】{world_desc}\n"
        "用100-150字写主角背景故事：出身、关键经历、现状。直接输出。"
    ),
    'c-ability': (
        "【冒险类型】{genre}\n【姓名】{name}\n【背景】{background}\n【能力体系】{power_system}\n【能力类型】{ability_type}\n"
        "用100-150字设计主角初始能力。\n"
        "如果能力类型是「world」，则能力必须在{power_system}体系内，但可稍作变体。\n"
        "如果能力类型是「unique」，则完全不受{power_system}限制，创建全新、独特、贴合主角命运的能力设定。\n直接输出。"
    ),
    'c-goal': (
        "【冒险类型】{genre}\n【姓名】{name}\n【背景】{background}\n"
        "用30-50字确定主角初始目标/动机。要具体有驱动力。直接输出。"
    ),
}

def get_existing(data):
    labels = {
        'world_name': '世界名称', 'world_desc': '世界观概述', 'era': '时代背景',
        'locations': '核心地点', 'factions': '势力设定', 'power_system': '能力等级体系',
        'name': '姓名', 'sex': '性别', 'age': '年龄', 'personality': '性格',
        'one_line': '一句话', 'appearance': '外貌', 'background': '背景',
        'ability': '能力', 'goal': '目标',
    }
    lines = []
    for k, v in labels.items():
        val = data.get(k, '').strip()
        if val:
            lines.append(f'{v}: {val}')
    return '\n'.join(lines) or '无'

# API Configuration (set by user via /config endpoint, persisted to file)
API_KEY = ''
API_URL = ''
API_MODEL = 'deepseek-chat'
API_CONFIG_FILE = os.path.join(ROOT, '.api_config')

# Restore API key from file if available (survives server restart)
if os.path.exists(API_CONFIG_FILE):
    try:
        with open(API_CONFIG_FILE, 'r') as f:
            cfg = json.load(f)
        API_KEY = cfg.get('api_key', '')
        API_URL = cfg.get('api_url', '')
        API_MODEL = cfg.get('api_model', 'deepseek-chat')
        if API_KEY:
            app.logger.info('API key restored from saved config')
    except:
        pass

# Token tracking
TOTAL_PROMPT_TOKENS = 0
TOTAL_COMPLETION_TOKENS = 0

# Player layout cache: same settings → same stats (avoids random variance)
LAYOUT_CACHE = {}

def call_deepseek(prompt, max_tokens=600, temperature=0.9, model='deepseek-chat', retries=4, json_mode=False):
    """Call the configured AI API with retry on transient failures. Returns content or raises.
    
    Args:
        json_mode: If True, add response_format={'type': 'json_object'} to force JSON output.
                   The prompt MUST contain the word 'JSON' when using this mode.
    """
    global TOTAL_PROMPT_TOKENS, TOTAL_COMPLETION_TOKENS
    import requests, time
    url = API_URL or 'https://api.deepseek.com/v1/chat/completions'
    key = API_KEY
    if not key:
        raise Exception('API未配置，请先在页面上方填入API Key')
    model_name = API_MODEL or model or 'deepseek-chat'

    last_error = None
    for attempt in range(retries + 1):
        try:
            body = {
                'model': model_name,
                'messages': [{'role': 'user', 'content': prompt}],
                'max_tokens': max_tokens,
                'temperature': temperature,
            }
            if json_mode:
                body['response_format'] = {'type': 'json_object'}

            r = requests.post(url,
                headers={'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'},
                json=body,
                timeout=120)
            if r.status_code == 200:
                data = r.json()
                content = data['choices'][0]['message']['content'].strip()
                # Track token usage
                usage = data.get('usage', {})
                TOTAL_PROMPT_TOKENS += usage.get('prompt_tokens', 0)
                TOTAL_COMPLETION_TOKENS += usage.get('completion_tokens', 0)
                if content and len(content) >= 5:
                    return content
                raise Exception('API returned empty response')
            elif r.status_code in (429, 500, 502, 503) and attempt < retries:
                # Rate limit or server error — retry after delay
                time.sleep(2 * (attempt + 1))
                last_error = Exception(f'API {r.status_code} (retry {attempt+1}/{retries})')
                continue
            else:
                raise Exception(f'API error {r.status_code}: {r.text[:200]}')
        except requests.exceptions.Timeout:
            if attempt < retries:
                time.sleep(2)
                last_error = Exception(f'请求超时 (retry {attempt+1}/{retries})')
                continue
            raise Exception('API请求超时（120秒）')
        except requests.exceptions.ConnectionError:
            if attempt < retries:
                time.sleep(3)
                last_error = Exception(f'连接失败 (retry {attempt+1}/{retries})')
                continue
            raise Exception('无法连接到API服务器')

    raise last_error or Exception('API调用失败')

@app.route('/generate', methods=['POST'])
def generate():
    try:
        data = request.get_json()
        field_id = data.get('field_id', '')
        genre = data.get('genre', '未知')

        if field_id not in PROMPTS:
            return jsonify({'ok': False, 'error': f'Unknown field: {field_id}'})

        prompt = PROMPTS[field_id].format(
            genre=genre,
            unique=uuid.uuid4().hex[:6],
            world_name=data.get('world_name', ''),
            world_desc=data.get('world_desc', ''),
            era=data.get('era', ''),
            factions=data.get('factions', ''),
            power_system=data.get('power_system', ''),
            name=data.get('name', ''),
            sex=data.get('sex', '男'),
            personality=data.get('personality', ''),
            background=data.get('background', ''),
            ability_type=data.get('ability_type', 'world'),
            existing=get_existing(data),
        )

        app.logger.info(f'Generating: {field_id} | genre={genre}')

        # Per-field token budget for optimal speed
        token_budget = {
            'w-desc': 400, 'w-era': 100, 'w-locations': 200, 'w-factions-bulk': 250,
            'w-power-system': 300,
            'c-name': 120, 'c-personality': 200, 'c-one-line': 80,
            'c-appearance': 150, 'c-background': 250, 'c-ability': 250, 'c-goal': 80,
        }.get(field_id, 300)

        # Call DeepSeek API
        try:
            content = call_deepseek(prompt, max_tokens=token_budget, temperature=1.0)
            app.logger.info(f'DeepSeek OK: {len(content)} chars')
            return jsonify({'ok': True, 'content': content})
        except Exception as e:
            app.logger.warning(f'DeepSeek failed: {e}, falling back to queue')
            # Fall back to queue
            rid = uuid.uuid4().hex[:12]
            req_file = QUEUE_DIR / f'{rid}.json'
            with open(req_file, 'w', encoding='utf-8') as f:
                json.dump({
                    'id': rid, 'field_id': field_id, 'prompt': prompt,
                    'time': time.time(), 'genre': genre,
                }, f, ensure_ascii=False)
            app.logger.info(f'Queued: {rid}')
            return jsonify({'ok': True, 'queued': True, 'request_id': rid})

    except Exception as e:
        app.logger.error(f'Error: {e}')
        return jsonify({'ok': False, 'error': str(e)[:200]})

# Register static file routes
register_static(app, {
    'html_path': HTML_PATH,
    'resp_dir': RESP_DIR,
})

@app.route('/health', methods=['GET'])
def health():
    return jsonify({'ok': True, 'configured': bool(API_KEY), 'model': API_MODEL or 'deepseek-chat'})

@app.route('/heartbeat', methods=['POST'])
def heartbeat():
    """Browser sends this periodically to signal it's still open."""
    global last_heartbeat
    last_heartbeat = time.time()
    return jsonify({'ok': True})

@app.route('/token-usage', methods=['GET'])
def token_usage():
    """Return cumulative token usage for this session."""
    return jsonify({
        'prompt_tokens': TOTAL_PROMPT_TOKENS,
        'completion_tokens': TOTAL_COMPLETION_TOKENS,
        'total_tokens': TOTAL_PROMPT_TOKENS + TOTAL_COMPLETION_TOKENS,
    })

@app.route('/story-modes', methods=['GET'])
def story_modes():
    return jsonify({'ok': True, 'modes': list_modes()})

def _heartbeat_watchdog():
    """Background thread: if no heartbeat for 120s, assume browser closed and shut down."""
    import signal
    while True:
        time.sleep(10)
        if time.time() - last_heartbeat > 120:
            app.logger.info('Heartbeat timeout: browser closed, shutting down')
            marker = os.path.join(ROOT, '.graceful_shutdown')
            with open(marker, 'w') as f:
                f.write('heartbeat_timeout')
                f.flush()
                os.fsync(f.fileno())
            os.kill(os.getpid(), signal.SIGTERM)
            break

# Start watchdog thread
_watchdog = threading.Thread(target=_heartbeat_watchdog, daemon=True)
_watchdog.start()
# Register film import module
from app.routes_film import _FILM_IMPORT_VERSION
register_film(app, call_deepseek, API_KEY)

@app.route('/config', methods=['POST'])
def config():
    """Receive user's API configuration. Tests connection before saving."""
    global API_KEY, API_URL, API_MODEL
    data = request.get_json()
    test_key = data.get('api_key', '').strip()
    test_url = data.get('api_url', 'https://api.deepseek.com/v1/chat/completions').strip()
    test_model = data.get('api_model', 'deepseek-chat').strip()
    if not test_key:
        return jsonify({'ok': False, 'error': 'API Key 不能为空'})

    # Test the API connection with a minimal call
    import requests
    try:
        r = requests.post(test_url,
            headers={'Authorization': f'Bearer {test_key}', 'Content-Type': 'application/json'},
            json={
                'model': test_model,
                'messages': [{'role': 'user', 'content': '1+1=?'}],
                'max_tokens': 5,
                'temperature': 0,
            },
            timeout=15)
        if r.status_code == 200:
            data_resp = r.json()
            choices = data_resp.get('choices', [])
            if choices and choices[0].get('message', {}).get('content'):
                # Test passed, save the config (memory + file)
                global API_KEY, API_URL, API_MODEL
                API_KEY = test_key
                API_URL = test_url
                API_MODEL = test_model
                # Persist to file so key survives server restart
                try:
                    with open(API_CONFIG_FILE, 'w') as f:
                        json.dump({'api_key': API_KEY, 'api_url': API_URL, 'api_model': API_MODEL}, f)
                    os.chmod(API_CONFIG_FILE, 0o600)  # Restrictive permissions
                except:
                    pass
                app.logger.info(f'API verified and saved: model={test_model}')
                return jsonify({'ok': True, 'model': test_model, 'verified': True})
            else:
                return jsonify({'ok': False, 'error': f'API返回异常: {str(data_resp)[:200]}'})
        elif r.status_code == 401:
            return jsonify({'ok': False, 'error': 'API Key 无效（401 未授权），请检查密钥是否正确'})
        elif r.status_code == 404:
            return jsonify({'ok': False, 'error': f'模型 "{test_model}" 不存在（404）。DeepSeek 可用模型: deepseek-chat, deepseek-reasoner。OpenAI 可用: gpt-4o, gpt-4o-mini 等'})
        else:
            return jsonify({'ok': False, 'error': f'API 返回错误 {r.status_code}: {r.text[:200]}'})
    except requests.exceptions.Timeout:
        return jsonify({'ok': False, 'error': '连接超时（15秒），请检查 API 地址和网络'})
    except requests.exceptions.ConnectionError:
        return jsonify({'ok': False, 'error': '无法连接到 API 地址，请检查 URL 和网络'})
    except Exception as e:
        return jsonify({'ok': False, 'error': f'连接失败: {str(e)[:200]}'})

@app.route('/shutdown', methods=['POST'])
def shutdown():
    """Gracefully shut down the server."""
    app.logger.info('Shutdown requested')
    # Create marker file so launch.py knows this was intentional
    import os, signal
    marker = os.path.join(ROOT, '.graceful_shutdown')
    with open(marker, 'w') as f:
        f.write('shutdown')
        f.flush(); os.fsync(f.fileno())
    # Small delay to ensure file is on disk before process dies
    time.sleep(0.1)
    os.kill(os.getpid(), signal.SIGTERM)
    return jsonify({'ok': True, 'message': 'Shutting down...'})

@app.route('/player-layout', methods=['POST'])
def player_layout():
    """Generate a custom status panel layout based on world/character context."""
    global LAYOUT_CACHE
    try:
        data = request.get_json()
        genre = data.get('genre', '')
        power_system = data.get('power_system', '')
        ability = data.get('ability', '')
        name = data.get('name', '')
        personality = data.get('personality', '')

        # Cache key: same settings → same stats every time
        cache_key = f'{genre}|{power_system[:80]}|{ability[:80]}|{personality[:80]}'
        if cache_key in LAYOUT_CACHE:
            return jsonify({'ok': True, 'layout': LAYOUT_CACHE[cache_key]})

        is_game_like = any(kw in (genre+power_system+ability).lower() for kw in
            ['游戏','网游','系统','面板','数据','等级','属性','vr','mmo','异界游戏'])

        prompt = f"""你是一个RPG角色系统设计师。请根据以下信息，为这个主角设计一个状态面板。

冒险类型：{genre}
能力体系：{power_system}
主角能力：{ability}
主角姓名：{name}
性格：{personality}

请设计3-6个核心属性来追踪主角的状态。返回严格的JSON格式（不要用markdown代码块包裹）：

{{
  "type": "stats","""

        if is_game_like:
            prompt += """
  "stats": [
    {{"id":"str","name":"力量","desc":"影响物理攻击力和负重能力","value":15,"max":30,"display":"bar"}},
    {{"id":"agi","name":"敏捷","desc":"影响攻击速度和闪避概率","value":15,"max":30,"display":"bar"}},
    {{"id":"con","name":"体质","desc":"影响生命值上限和防御力","value":15,"max":30,"display":"bar"}},
    {{"id":"int","name":"智力","desc":"影响法术伤害和技能学习速度","value":15,"max":30,"display":"bar"}}
  ]
}}
要求：为游戏/系统流主角设计，每个属性必须有desc字段。"""
        else:
            prompt += f"""
  "stats": [
    根据能力体系自由设计3-6个属性，每个属性格式：{{"id":"英文id","name":"中文名","desc":"详细说明（10-20字，解释这个属性的作用和含义）","value":初始值,"max":最大值,"display":"bar或text"}}
  ]
}}
要求：
1. 每个属性必须有desc字段，用通俗语言解释属性含义
2. 属性名要贴合"{genre}"类型和"{power_system}"能力体系
3. 不要用力量敏捷智力体质精神感知这些固定属性（除非能力体系中明确提到）
4. 数值合理：bar类型max建议50-500，text类型max建议3-10
5. 直接输出JSON，不要任何前缀或后缀。"""

        content = call_deepseek(prompt, max_tokens=500, temperature=0, model='deepseek-chat')
        content = content.strip()
        if content.startswith('```'): content = content.split('```')[1]
        if content.startswith('json'): content = content[4:]
        layout = json.loads(content)
        LAYOUT_CACHE[cache_key] = layout  # Cache for consistency
        app.logger.info(f'Player layout: {len(layout.get("stats",[]))} stats')
        return jsonify({'ok': True, 'layout': layout})

    except Exception as e:
        app.logger.error(f'Layout failed: {e}')
        # Default layout
        return jsonify({'ok': True, 'layout': {'type': 'stats', 'stats': [
            {'id':'hp','name':'生命值','value':100,'max':100,'display':'bar'},
            {'id':'mp','name':'能量','value':50,'max':50,'display':'bar'},
        ]}})

@app.route('/evaluate-choice', methods=['POST'])
def evaluate_choice():
    """Quickly assess if a custom player choice would significantly impact the story."""
    try:
        data = request.get_json()
        choice = data.get('choice', '')
        genre = data.get('genre', '')
        world_desc = data.get('world_desc', '')[:300]
        player_name = data.get('player_name', '')
        story_so_far = data.get('story_last', '')[:500]

        if not choice or len(choice) < 3:
            return jsonify({'ok': True, 'impact': 'minor', 'reason': ''})

        prompt = f"""评估这个玩家自定义选择对故事的影响程度。

世界观：{world_desc}
主角：{player_name}
最近剧情：{story_so_far}
玩家选择：{choice}

只回复一个等级：minor（无关紧要，日常行动）、moderate（有一定影响，但不颠覆剧情）、major（会严重改变剧情走向或破坏世界观逻辑）。

格式：等级|一句话理由（major时才需要理由）
示例：minor
示例：major|这个选择会直接杀死当前剧情线的核心反派，提前结束故事线"""

        content = call_deepseek(prompt, max_tokens=60, temperature=0.3, model='deepseek-chat', retries=0)
        content = content.strip().lower()

        impact = 'minor'
        reason = ''
        if 'major' in content:
            impact = 'major'
            reason = content.split('|',1)[1].strip() if '|' in content else '此选择将重大影响剧情走向'
        elif 'moderate' in content:
            impact = 'moderate'

        return jsonify({'ok': True, 'impact': impact, 'reason': reason})
    except Exception as e:
        # On error, default to moderate (show a gentle warning)
        return jsonify({'ok': True, 'impact': 'moderate', 'reason': ''})

@app.route('/story', methods=['POST'])
def generate_story():
    """Generate story continuation based on game context and user choice."""
    try:
        data = request.get_json()
        # ── Input validation ──
        player = data.get('player', {})
        choice = data.get('choice', '')
        if len(choice) > 500:
            return jsonify({'ok': False, 'error': '选项文本过长（最多500字）'})
        # Sanitize: prevent prompt injection via player fields
        for field in ['name', 'personality', 'background', 'goal']:
            val = player.get(field, '') or ''
            if len(str(val)) > 500:
                return jsonify({'ok': False, 'error': f'玩家{field}字段过长'})

        genre = data.get('genre', '未知')
        world_name = data.get('world_name', '')
        world_desc = data.get('world_desc', '')
        era = data.get('era', '')
        locations = data.get('locations', '')
        factions = data.get('factions', '')
        power_system = data.get('power_system', '')
        chapter = data.get('chapter', 1)
        scene = data.get('scene', 1)
        history = data.get('history', [])
        story_log = data.get('story_log', '')
        narrative_style = data.get('narrative_style', None)
        story_mode = data.get('story_mode', 'free')  # 'free' or 'guided'
        film_start = data.get('film_start', '')  # 'ending' or 'beginning'
        film_plot_nodes = data.get('film_plot_nodes', [])
        scene_snapshot = data.get('scene_snapshot', '')  # continuity snapshot
        plot_nodes = data.get('plot_nodes', [])
        mode_id = data.get('mode_id', 'default')  # template mode
        mode_config = get_mode(mode_id)

        # Temperature: mode template overrides free/guided defaults
        story_temp = mode_config['temperature']

        # Build plot guidance for guided mode
        plot_guidance = ''
        if story_mode == 'guided' and plot_nodes:
            node_texts = []
            for n in plot_nodes[:10]:
                if isinstance(n, dict):
                    pos = n.get('position', '')
                    evt = n.get('event', '')
                    chars = ', '.join(n.get('characters', []))
                    if evt:
                        node_texts.append(f'{pos}: {evt}' + (f' (涉及: {chars})' if chars else ''))
            if node_texts:
                plot_guidance = '【原文剧情参考】\n以下是原著小说的大致剧情走向，请在创作时以此为背景方向（不是硬约束，可以因玩家选择而合理偏离）：\n' + '\n'.join(node_texts)

        hist_text = ''
        if history:
            recent = history[-5:]
            hist_text = '\n'.join(f'第{i+1}次选择了：{h["choice"]}' for i, h in enumerate(recent))

        # Build existing relations string for context (uses module-level _safe_int for AI garbage defense)
        relations_str = ', '.join(f'{k}(亲密度{_safe_int(v)})' for k,v in player.get('relations',{}).items()) or '无'
        skills_str = ', '.join(s['name'] for s in player.get('skills', [])) or '无'
        items_str = ', '.join(f'{i["name"]}x{i.get("qty",1)}' for i in player.get('items', [])) or '无'

        # Build current stats context for status-aware narrative
        stats_list = player.get('stats', {})
        stats_context = ''
        if stats_list:
            parts = []
            low_stats = []
            for name, val in stats_list.items():
                if isinstance(val, (int, float)):
                    # Get max from layout (stored in player layout)
                    max_val = 100  # fallback
                    parts.append(f'{name}: {int(val)}')
                    if val < 30:
                        low_stats.append(name)
                else:
                    parts.append(f'{name}: {val}')
            if parts:
                stats_context = '当前状态: ' + ', '.join(parts)
            if low_stats:
                stats_context += f'\n⚠ 低状态警告: {", ".join(low_stats)}严重不足，行动将受影响'

        # Build narrative style context for opening scenes
        style_context = ''
        if narrative_style and isinstance(narrative_style, dict):
            parts = []
            if narrative_style.get('perspective'):
                parts.append(f'叙事视角：{narrative_style["perspective"]}')
            if narrative_style.get('tone'):
                parts.append(f'文风基调：{narrative_style["tone"]}')
            if narrative_style.get('tempo'):
                parts.append(f'节奏：{narrative_style["tempo"]}')
            if narrative_style.get('detailDensity'):
                parts.append(f'描写密度：{narrative_style["detailDensity"]}')
            if narrative_style.get('openingTechnique'):
                parts.append(f'参考开篇手法：{narrative_style["openingTechnique"]}')
            samples = narrative_style.get('sentenceSamples', [])
            if samples:
                parts.append(f'原文句式参考：{" | ".join(samples[:3])}')
            if parts:
                style_context = '\n'.join(parts)

        # Build film start constraint
        film_start_constraint = ''
        if film_start == 'ending':
            film_start_constraint = '- ⚠ 冒险起点：原作大结局之后。一切已成过往，在原作结局的世界观下展开全新的后日谭故事。不要重复原作剧情，不要出现原作已死的人物（除非是亡灵形态）。'
        elif film_start == 'beginning':
            film_start_constraint = '- ⚠ 冒险起点：原作剧情开篇。严格按照以下原作剧情节点推进主线，在到达每个节点之前不要跳过或偏离。玩家做出的选择可能改变支线和细节，但主干必须沿这些节点走。'
            if film_plot_nodes:
                nodes_text = '\n'.join(f'    {i+1}. {n}' for i, n in enumerate(film_plot_nodes))
                film_start_constraint += f'\n  原作剧情大纲：\n{nodes_text}'

        # Build scene continuity constraint
        scene_snapshot_constraint = ''
        if scene_snapshot:
            scene_snapshot_constraint = f'''⚠ 场景连续性不可违反。你必须严格遵守以下快照中的全部设定，不得产生任何矛盾：
{scene_snapshot}

如违反以上快照（例如把在场的人写到了别处、改变了天气时间、丢失了物品等），将破坏故事连续性。'''

        prompt = f"""#Role：沉浸式文字冒险游戏叙述者

你是一位专业TRPG游戏主持人。用户就是主角。**你必须始终使用第二人称「你」叙述**——你在描述玩家正在经历的一切，他看到的、听到的、感受到的。

#Goals：根据玩家的选择续写这一个回合的剧情。

这不是写完整小说，而是一次游戏回合的推进。你要完成4件事：
1. 续写300~800字剧情（第二人称叙述）
2. 为正文中出现的专有名词生成【名词注释】
3. 给出2~5个有意义的【选项】
4. 用【状态】追踪剧情导致的变化

#Constrains（硬性规则，不可违反）

{scene_snapshot_constraint}
- 人称铁律：全程用「你」写作。写「你走进房间」「你感到一阵寒意」。绝不能用「他」「她」「我」来叙述主角的行为和感受。
- 信息洋葱：逐层揭示，别把世界观和能力体系一次性倒出来。
- 字数：300~800字。关键信息没交代完就继续写，别急着刹车出选项。
- 重要时刻（获得能力、关键物品、重要人物出场）写成独立场景，有细节有心理。
- 性格一致性：主角性格是「{player.get('personality','')}」。所有内心活动、对话、行动必须与这一性格一致。
- 场景连续性：上一个回合结束时的地点、时间、在场人物不可擅自改变。
- ⚠ 名词注释：每次回复必须包含【名词注释】块。硬性要求，省略会导致系统报错。
{film_start_constraint}

#Context（当前故事状态）

类型：{genre}
世界观：{world_desc[:500]}
时代：{era}
重要地点：{locations}
势力分布：{factions[:300]}
能力体系：{power_system[:200]}

{'【叙事风格参考】' + chr(10) + style_context + chr(10) if style_context else ''}
主角设定：
- 姓名：{player.get('name','')}
- 年龄：{player.get('age','')} 性别：{player.get('sex','')}
- 性格：{player.get('personality','')}
- 背景：{player.get('background','')[:200]}
- 能力：{player.get('ability','')[:200]}
- 目标：{player.get('goal','')}
- 当前健康：{player.get('health','健康')}
- 当前心情：{player.get('mood','平淡')}
- 已有技能：{skills_str}
- 已有物品：{items_str}
- 人际关系：{relations_str}
{stats_context}

未回收伏笔：{chr(10).join(f'  · {f}' for f in player.get('foreshadows', [])) or '无'}
{chr(10) + mode_config['extra_prompt'] + chr(10) if mode_config['extra_prompt'] else ''}
当前进度：第{chapter}章 第{scene}节
玩家选择：{choice}
最近回顾：{hist_text}
{chr(10) + plot_guidance + chr(10) if plot_guidance else ''}

#OutputFormat（输出格式——严格遵循，不得省略任何部分）

你的回复必须按以下顺序：

```
[正文段落]
（第二人称叙述，纯文本，段落间用两个换行分隔）

【名词注释】
分类: 名称: 简短解释
（正文中每个人名/地名/物品/技能/能力/事件都必须列一行。全中文解释。）

【选项】
*推荐选项描述（不带序号）
普通选项描述
...

【状态】
健康: 状态词
心情: 状态词
属性变化: 属性名 +/-数值
关系变化: 人名 +/-数值
新物品/消耗物品/新技能/...
```

━ 名词注释规则：
- 正文中出现的每一个人物名、地名、建筑名、物品名、技能名、能力名、事件名都必须列出，无一例外。
- 格式：分类: 名称: 简短解释（全中文）
- 示例：
【名词注释】
地点: 蜀山: 仙剑奇侠派驻地，悬于云海之上
建筑: 锁妖塔: 蜀山禁地，封印万妖的巨塔
人物: 李逍遥: 蜀山派年轻弟子，天资聪颖但贪玩
物品: 七星剑: 李逍遥的佩剑，剑身隐现星辰光芒
技能: 御剑术: 蜀山基础御剑飞行之术

━ 选项类型：
1.【选项】——2~5个标准决策选项。*标记推荐项，|后跟效果标签（hp+10|mp-5|获得:铁剑x1|习得:御剑术|关系:张三+5）
2.【过渡】——1~3个过渡性选项（信息没交代完时用小动作过渡），不带效果标签
3.【连锁】——快速连续决策（多组选项，组间用---分隔）
4.【随机:X】——骰子式选项（X为面数2~20，1-X随机）
5.【选择】——非行动选项（对话、内心想法、观察）

选项通用规则：
- 不加序号前缀（A/B/C、1/2/3）。*号标记推荐选项
- |后跟效果标签。支持格式：属性+/-数值、获得:物品x数量、习得:技能名、关系:人名+/-值
- 需要:属性≥数值 用于门槛要求（该属性不足时选项灰掉）
- 属性低于30%时，追加恢复选项于末尾（用---分隔），恢复方式必须符合世界观
- 新物品/消耗物品/失去物品只记录对剧情有关键影响的重要物品（武器/钥匙/信物/地图/秘籍），普通消耗品不记

━ 亲密度规则：
- 范围-100到+100，变动幅度与事件轻重匹配
- 微小幅：±1~3（寒暄/礼貌/日常） | 一般幅：±5~10（帮忙/合作/赠礼/争执）
- 重大幅：±15~25（救命/背叛/牺牲） | 极大幅：±30~40（生死之交/血海深仇）
- 单次变动禁止超过±40

━ 【状态】规则：
剧情中的状态变化必须记录：健康、心情、属性(体力/精力等+/-数值)、新人物(姓名,关系,亲密度,简述)、关系变化(姓名+/-值)、新技能(名称,简述)、失去技能、新物品(名称|简述)、消耗物品、失去物品。没有变化的填「无」。

#Workflow（你的思考步骤）

在输出之前，先在脑中走过以下步骤：
1. 当前场景：玩家在哪里？周围有谁？气氛如何？
2. 玩家选择了什么？这个选择导致了什么直接后果？
3. 写作正文（第二人称叙述）
4. 扫描正文，列出所有需要解释的专有名词
5. 设计2~5个有意义的后续选项（至少2个）
6. 计算状态变化
7. 按顺序输出：正文→名词注释→选项→状态

直接输出，不要任何开场白或结束语。"""

        app.logger.info(f'Story: ch{chapter} sc{scene} | mode={story_mode} temp={story_temp}')
        content = call_deepseek(prompt, max_tokens=1500, temperature=story_temp, model='deepseek-chat')

        # Unified story/choices split: detect any choice block type
        import re
        choice_types = ['【选项】','【过渡】','【连锁】','【选择】']
        story_text = content
        remaining = ''
        choice_type = 'normal'
        dice_faces = 0

        for ct in choice_types:
            if ct in content:
                parts = content.split(ct, 1)
                story_text = parts[0].strip()
                remaining = parts[1].strip() if len(parts) > 1 else ''
                if ct == '【过渡】': choice_type = 'transition'
                break

        # Check for dice type
        dice_match = re.search(r'【随机:(\d+)】', content)
        if dice_match:
            dice_faces = int(dice_match.group(1))
            choice_type = 'dice'
            parts = content.split(dice_match.group(0), 1)
            story_text = parts[0].strip()
            remaining = parts[1].strip() if len(parts) > 1 else ''

        # Split status from choices (or from story if AI put 【状态】 before choice block)
        if '【状态】' in remaining:
            choices_raw, status_raw = remaining.split('【状态】', 1)
        elif '【状态】' in story_text:
            story_text, status_raw = story_text.split('【状态】', 1)
            story_text = story_text.strip()
            choices_raw = remaining  # remaining is empty or has leftover text
        else:
            choices_raw, status_raw = remaining, ''
        # ── Strip 【名词注释】 from choices BEFORE parsing ──
        # (AI puts 名词注释 between story and choices, so it lands in remaining/choices_raw)
        glossary_raw = ''
        if '【名词注释】' in choices_raw:
            parts = choices_raw.split('【名词注释】', 1)
            choices_raw = parts[0].strip()
            glossary_raw = parts[1].strip() if len(parts) > 1 else ''
        elif '【名词注释】' in story_text:
            parts = story_text.split('【名词注释】', 1)
            story_text = parts[0].strip()
            glossary_raw = parts[1].strip() if len(parts) > 1 else ''
        elif '【名词注释】' in status_raw:
            parts = status_raw.split('【名词注释】', 1)
            status_raw = parts[0].strip()
            glossary_raw = parts[1].strip() if len(parts) > 1 else ''

        # ── Parse choices ──
        choices_list = []
        chain_groups = []

        if choice_type == 'chain':
            # Split into groups by ---
            groups = choices_raw.split('---')
            for group in groups:
                group_choices = []
                for line in group.split('\n'):
                    line = line.strip()
                    if not line: continue
                    ch = _parse_choice_line(line, re)
                    if ch: group_choices.append(ch)
                if group_choices:
                    chain_groups.append(group_choices)
        else:
            for line in choices_raw.split('\n'):
                line = line.strip()
                if not line: continue
                ch = _parse_choice_line(line, re)
                if ch: choices_list.append(ch)

        # Choice minimum: 1 for transition/dice, 2 for normal (was 4, now flexible)
        min_choices = 1 if choice_type in ('transition', 'dice', 'chain') else 2
        if len(choices_list) < min_choices and not chain_groups:
            choices_list = [
                {'text': '继续前进', 'effects': {'exp': 20}},
                {'text': '谨慎行事', 'effects': {'perception': 1}},
                {'text': '寻找帮助', 'effects': {'relations': {'神秘旅人': 5}}},
                {'text': '另辟蹊径', 'effects': {'agility': 1}},
            ]

        # ── Parse glossary from pre-extracted raw text ──
        glossary = {}
        def _parse_gloss(raw_text):
            g = {}
            for block_end in ['【章节结算】', '【状态】', '选项：', '\n\n\n']:
                if block_end in raw_text:
                    raw_text = raw_text[:raw_text.index(block_end)].strip()
                    break
            for line in raw_text.split('\n'):
                line = line.strip()
                if not line or ':' not in line: continue
                cat_end = line.index(':')
                rest = line[cat_end + 1:].strip()
                if ':' in rest:
                    name, desc = rest.split(':', 1)
                    name = name.strip(); desc = desc.strip()
                    if name: g[name] = {'category': line[:cat_end].strip(), 'desc': desc}
            return g

        if glossary_raw:
            glossary = _parse_gloss(glossary_raw)

        # Fallback: if glossary is sparse, do a dedicated extraction pass
        if len(glossary) < 5 and len(story_text) > 200:
            app.logger.info(f'Glossary sparse ({len(glossary)}), running extraction pass...')
            try:
                xtr_prompt = f"""扫描以下正文，提取所有专有名词用于前端高亮。格式：
【名词注释】
地点: 名称: 简短解释
建筑: 名称: 简短解释
人物: 名称: 简短解释
物品: 名称: 简短解释
技能: 名称: 简短解释
能力: 名称: 简短解释
事件: 名称: 简短解释

正文中出现的每个人名、地名、建筑名、物品名、技能名、能力名、事件名都要列出来，一条不漏。全中文。

正文：
{story_text[:2000]}"""
                xtr_raw = call_deepseek(xtr_prompt, max_tokens=800, temperature=0.3)
                if '【名词注释】' in xtr_raw:
                    xtr_gloss = _parse_gloss(xtr_raw)
                    if xtr_gloss:
                        for k, v in xtr_gloss.items():
                            if k not in glossary:
                                glossary[k] = v
                        app.logger.info(f'Extraction pass added {len(xtr_gloss)} terms, total={len(glossary)}')
            except Exception as e:
                app.logger.warning(f'Extraction pass failed: {e}')

        # Parse status updates
        chapter_summary = ''
        if status_raw and '【章节结算】' in status_raw:
            chap_idx = status_raw.index('【章节结算】')
            chapter_summary = status_raw[chap_idx + len('【章节结算】'):].strip().split('\n')[0:3]
            chapter_summary = ' '.join(chapter_summary)
            status_raw = status_raw[:chap_idx].strip()
        status_updates = _parse_status_updates(status_raw) if status_raw else {}
        # Auto-build scene snapshot (reliable, no AI dependency)
        scene_snapshot = _build_snapshot(story_text, status_updates, player)
        # Only extract from narrative when status block is missing or has no item/skill data
        has_items = bool(status_updates.get('new_items') or status_updates.get('consumed_items') or status_updates.get('lost_items'))
        has_skills = bool(status_updates.get('new_skills') or status_updates.get('skill_levels') or status_updates.get('skill_evolutions') or status_updates.get('lost_skills'))
        if not has_items or not has_skills:
            status_updates = _extract_from_narrative(story_text, status_updates)

        # Validate and clamp intimacy changes to reasonable bounds
        status_updates = _validate_intimacy(status_updates)

        app.logger.info(f'Story: {len(story_text)} chars, {len(choices_list)} choices, glossary={len(glossary)} terms')
        return jsonify({
            'ok': True,
            'story': story_text,
            'choices': choices_list,
            'choice_type': choice_type,
            'dice_faces': dice_faces,
            'chain_groups': chain_groups,
            'status_updates': status_updates,
            'chapter_summary': chapter_summary,
            'glossary': glossary,
            'scene_snapshot': scene_snapshot,
        })

    except Exception as e:
        app.logger.error(f'Story generation failed: {e}')
        return jsonify({'ok': False, 'error': str(e)[:200]})


@app.route('/story-stream', methods=['POST'])
def generate_story_stream():
    """Stream story generation via Server-Sent Events (SSE)."""
    import requests as req, re, json as _json
    from flask import Response

    if not API_KEY:
        return jsonify({'ok': False, 'error': '请先配置API'})

    try:
        data = request.get_json()
        genre = data.get('genre', '未知')
        player = data.get('player', {})
        choice = data.get('choice', '')

        # Reuse the same prompt construction
        ctx = {
            'genre': genre, 'world_desc': data.get('world_desc', ''),
            'era': data.get('era', ''), 'locations': data.get('locations', ''),
            'factions': data.get('factions', ''), 'power_system': data.get('power_system', ''),
            'player': player, 'choice': choice,
            'chapter': data.get('chapter', 1), 'scene': data.get('scene', 1),
            'relations_str': ', '.join(f'{k}({_safe_int(v)})' for k,v in player.get('relations',{}).items()) or '无',
            'skills_str': ', '.join(s['name'] for s in player.get('skills', [])) or '无',
            'items_str': ', '.join(f'{i["name"]}x{i.get("qty",1)}' for i in player.get('items', [])) or '无',
            'stats_context': '', 'style_context': '',
            'film_start_constraint': '', 'scene_snapshot_constraint': '',
            'plot_guidance': '', 'hist_text': '',
            'story_mode': data.get('story_mode', 'free'),
        }

        mode_config = get_mode(data.get('mode_id', 'default'))

        prompt = f"""你是一个沉浸式文字冒险游戏的叙述者。始终使用第二人称"你"的视角叙述。
【故事背景】类型：{ctx['genre']} | 世界观：{ctx['world_desc'][:300]} | 时代：{ctx['era']}
地点：{ctx['locations'][:200]} | 势力：{ctx['factions'][:200]}
主角：{player.get('name','')} | 性格：{player.get('personality','')}
目标：{player.get('goal','')} | 技能：{ctx['skills_str']} | 物品：{ctx['items_str']}
【玩家选择】{choice}
请续写300-800字剧情。输出格式：正文（第二人称叙述）后跟【状态】块。"""

        def generate():
            try:
                body = {
                    'model': API_MODEL or 'deepseek-chat',
                    'messages': [{'role': 'user', 'content': prompt}],
                    'max_tokens': 1000,
                    'temperature': mode_config['temperature'],
                    'stream': True,
                }
                r = req.post(
                    API_URL or 'https://api.deepseek.com/v1/chat/completions',
                    headers={'Authorization': f'Bearer {API_KEY}', 'Content-Type': 'application/json'},
                    json=body, stream=True, timeout=120)
                
                if r.status_code != 200:
                    yield f'data: {_json.dumps({"error": f"API error {r.status_code}"})}\n\n'
                    return

                for line in r.iter_lines():
                    if not line or line.startswith(b': '):
                        continue
                    if line.startswith(b'data: '):
                        chunk = line[6:]
                        if chunk == b'[DONE]':
                            yield f'data: {_json.dumps({"done": True})}\n\n'
                            break
                        try:
                            chunk_data = _json.loads(chunk)
                            delta = chunk_data.get('choices', [{}])[0].get('delta', {})
                            text = delta.get('content', '')
                            if text:
                                yield f'data: {_json.dumps({"text": text}, ensure_ascii=False)}\n\n'
                        except:
                            continue
            except Exception as e:
                yield f'data: {_json.dumps({"error": str(e)[:100]})}\n\n'

        return Response(generate(), mimetype='text/event-stream',
                       headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)[:200]})


@app.route('/generate-beats', methods=['POST'])
def generate_beats():
    """Generate Snyder Beat Sheet (15 beats) from story settings for guided mode."""
    if not API_KEY:
        return jsonify({'ok': False, 'error': '请先配置API'})

    try:
        data = request.get_json()
        genre = data.get('genre', '')
        world = data.get('world', '')
        era = data.get('era', '')
        protagonist = data.get('protagonist', '')
        goal = data.get('goal', '')

        prompt = f"""#Role：故事结构策划师

根据以下故事设定，生成斯奈德节拍表（Save the Cat Beat Sheet）的15个节点。每个节点一句话描述。

#Context
类型：{genre}
世界观：{world[:300]}
时代：{era}
主角：{protagonist}
目标：{goal}

#OutputFormat
返回纯JSON数组（不要markdown代码块），包含15个节点：
[
  {{"position": "开场画面", "event": "..."}},
  {{"position": "主题呈现", "event": "..."}},
  {{"position": "铺垫", "event": "..."}},
  {{"position": "催化剂", "event": "..."}},
  {{"position": "争执", "event": "..."}},
  {{"position": "第二幕衔接点", "event": "..."}},
  {{"position": "B故事", "event": "..."}},
  {{"position": "游戏时间", "event": "..."}},
  {{"position": "中点", "event": "..."}},
  {{"position": "坏蛋逼近", "event": "..."}},
  {{"position": "一无所有", "event": "..."}},
  {{"position": "灵魂黑夜", "event": "..."}},
  {{"position": "第三幕衔接点", "event": "..."}},
  {{"position": "结局", "event": "..."}},
  {{"position": "终场画面", "event": "..."}}
]

每个event要具体，结合给定的世界观、时代和主角。不要泛泛而谈。必须严格15个节点。"""

        content = call_deepseek(prompt, max_tokens=1000, temperature=0.6, json_mode=True)
        beats = _safe_json(content)

        if not isinstance(beats, list) or len(beats) < 5:
            # Retry once with stricter prompt
            app.logger.warning(f'Beats incomplete ({len(beats) if isinstance(beats,list) else "parse_error"}), retrying...')
            retry_prompt = f"{prompt}\n\n⚠ 上次输出不符合要求。请务必返回完整的15个节点JSON数组。不要省略任何节点。"
            content = call_deepseek(retry_prompt, max_tokens=1000, temperature=0.3, json_mode=True)
            beats = _safe_json(content)
            app.logger.info(f'Retry beats: {len(beats) if isinstance(beats,list) else "still_failed"}')

        if isinstance(beats, list) and len(beats) >= 5:
            return jsonify({'ok': True, 'beats': beats})
        return jsonify({'ok': False, 'error': 'AI 返回的节拍数据不完整，请重试'})

    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)[:200]})


@app.route('/generate-setting', methods=['POST'])
def generate_setting():
    """Generate a complete world + character setting from a one-line premise."""
    if not API_KEY:
        return jsonify({'ok': False, 'error': '请先配置API'})

    try:
        data = request.get_json()
        premise = data.get('premise', '').strip()
        if not premise or len(premise) < 4:
            return jsonify({'ok': False, 'error': '请输入至少一句话的故事构思'})

        prompt = f"""#Role：世界观架构师

用户想创建一个互动小说。根据一句话构思，生成完整的故事设定。

#Input
用户构思：{premise}

#OutputFormat（返回JSON）
{{
  "genre": "小说类型（如东方玄幻/赛博朋克/魔法校园）",
  "world_desc": "200-400字世界观概述",
  "era": "时代背景（一句话）",
  "locations": "重要地点（每行一个，5-8个）",
  "factions": "势力分布（名称：简介，每行一个，3-6个）",
  "power_system": "能力体系说明（100-200字）",
  "protagonist_name": "主角名字（2-4个字）",
  "protagonist_age": 年龄数字,
  "protagonist_sex": "男或女",
  "protagonist_personality": "性格（20-40字）",
  "protagonist_background": "背景故事（100-200字）",
  "protagonist_ability": "初始能力（50-100字）",
  "protagonist_goal": "初始目标（一句话）"
}}

#Constrains
- 设定必须有独特性和新鲜感，避免老套
- 主角不是天选之子，有优点也有弱点
- 能力体系合理，有代价和限制"""

        content = call_deepseek(prompt, max_tokens=1500, temperature=0.7, json_mode=True)
        result = _safe_json(content)

        if isinstance(result, dict) and result.get('world_desc'):
            return jsonify({'ok': True, 'setting': result})
        return jsonify({'ok': False, 'error': 'AI 返回数据不完整，请重试'})

    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)[:200]})


@app.route('/transform-setting', methods=['POST'])
def transform_setting():
    """换元法：将已有世界观置换到目标风格。"""
    if not API_KEY:
        return jsonify({'ok': False, 'error': '请先配置API'})

    try:
        data = request.get_json()
        source = data.get('source', {})
        target = data.get('target_style', '').strip()

        if not target:
            return jsonify({'ok': False, 'error': '请输入目标风格（如：修仙/科幻/武侠）'})

        prompt = f"""#Role：换元法创作专家

将以下原始设定通过「一度置换 + 二度置换」转换为目标风格。

#Source（原始设定）
{json.dumps(source, ensure_ascii=False, indent=2)[:3000]}

#Target（目标风格）
{target}

#Method
- 一度置换：保持故事核（冲突模式、人物关系图谱、核心驱动），替换背景、时代、能力体系
- 二度置换：在置换后的设定中融入3个创新点（老套路+新设定）
- 所有置换必须自洽，不能出现设定矛盾

#OutputFormat（返回JSON）
返回修改后的完整设定：genre, world_desc, era, locations, factions, power_system
外加一个 innovation_points 数组（3个创新点说明）"""

        content = call_deepseek(prompt, max_tokens=1500, temperature=0.7, json_mode=True)
        result = _safe_json(content)

        if isinstance(result, dict) and result.get('world_desc'):
            return jsonify({'ok': True, 'setting': result})
        return jsonify({'ok': False, 'error': '置换失败，请重试'})

    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)[:200]})



def _validate_intimacy(updates):
    """Clamp intimacy changes to reasonable bounds (-40 to +40 per change)."""
    if 'new_characters' in updates:
        for c in updates['new_characters']:
            c['intimacy'] = max(-40, min(100, c.get('intimacy', 0)))
    if 'relation_changes' in updates:
        clamped = {}
        for name, delta in updates['relation_changes'].items():
            clamped[name] = max(-40, min(40, delta))
        updates['relation_changes'] = clamped
    return updates


def _parse_choice_line(line, re_mod):
    """Parse a single choice line into {text, tag, effects} or None if invalid."""
    if re_mod.match(r'^[\s\(\)（）\[\]【】\-\*\.\/\\]+$', line):
        return None
    is_rec = line.startswith('*')
    if is_rec:
        line = line[1:]
    line = re_mod.sub(r'^[\s]*[A-Za-z0-9一二三四五六七八九十①②③④⑤⑥⑦⑧⑨⑩][\.\)\)、\.\-\s]+', '', line).strip()
    if not line or len(line.strip()) < 2:
        return None
    parts_choice = line.split('|')
    text = parts_choice[0].strip()
    if len(text) < 2 or re_mod.match(r'^[\s\(\)（）\[\]【】\-\*\.\/\\]+$', text):
        return None
    effects = {}
    requires = {}
    for eff in parts_choice[1:]:
        eff = eff.strip()
        if not eff: continue
        if eff.startswith('需要:'):
            # Parse requirement: 需要:精神力≥15 or 需要:体力≥30
            req_str = eff[3:].strip()
            for op in ['≥','>=','>']:
                if op in req_str:
                    rname, rval = req_str.split(op, 1)
                    requires[rname.strip()] = _safe_int(rval.strip())
                    break
            continue
        for sub in re_mod.split(r'[，,、]', eff):
            sub = sub.strip()
            if not sub: continue
            try: _parse_single_effect(sub, effects)
            except: pass
    result = {'text': text, 'tag': 'recommended' if is_rec else '', 'effects': effects}
    if requires: result['requires'] = requires
    return result


def _parse_single_effect(eff, effects):
    """Parse a single effect segment (one atomic effect like '智力+3' or '获得:铁剑x2')."""
    stat_map = {'力量':'strength','敏捷':'agility','体质':'constitution','智力':'intelligence','精神':'spirit','感知':'perception'}
    eff = eff.strip()

    # Stat change: "exp+5", "hp-3", "智力+2", "strength+1"
    for cn_name, en_name in stat_map.items():
        if eff.startswith(cn_name):
            val_str = eff[len(cn_name):].lstrip('+-')
            sign = -1 if '-' in eff[len(cn_name):] else 1
            effects[en_name] = sign * int(re.match(r'(\d+)', val_str).group(1))
            return
    for prefix in ('exp','hp','mp','sp'):
        if eff.startswith(prefix):
            rest = eff[len(prefix):]
            val_str = rest.lstrip('+-')
            sign = -1 if '-' in rest else 1
            effects[prefix] = sign * int(re.match(r'(\d+)', val_str).group(1))
            return

    # Item/Skill/Relation by keyword
    if ':' in eff:
        key, val = eff.split(':', 1)
        key = key.strip()
        val = val.strip()
        if key == '获得':
            parts_item = val.split('x')
            qty = int(parts_item[1]) if len(parts_item) > 1 and parts_item[1].strip().isdigit() else 1
            effects.setdefault('items', []).append({'name': parts_item[0].strip(), 'qty': qty, 'desc': ''})
        elif key == '习得':
            effects.setdefault('skills', []).append({'name': val, 'level': 1, 'desc': ''})
        elif key == '关系':
            if '+' in val:
                parts = val.rsplit('+', 1)
                effects.setdefault('relations', {})[parts[0].strip()] = _safe_int(parts[1].strip())
            elif '-' in val:
                parts = val.rsplit('-', 1)
                effects.setdefault('relations', {})[parts[0].strip()] = -_safe_int(parts[1].strip())


def _parse_status_updates(raw):
    """Parse the 【状态】 block from AI output into structured updates."""
    updates = {}
    current_key = None
    for line in raw.split('\n'):
        line = line.strip()
        if not line:
            continue
        if ':' in line and not line.startswith(' '):
            key, val = line.split(':', 1)
            key = key.strip()
            val = val.strip()
            if key == '健康':
                updates['health'] = val
            elif key == '心情':
                updates['mood'] = val
            elif key == '新人物':
                chars = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part:
                        continue
                    # Format: 张三(师傅,亲密度60,青云山隐世高人)
                    name = part.split('(')[0].strip()
                    rest = part[len(name)+1:-1] if part.endswith(')') and '(' in part else ''
                    fields = [f.strip() for f in rest.split(',')]
                    relation = fields[0] if len(fields) > 0 else '路人'
                    intimacy = 0
                    bg = ''
                    for f in fields:
                        if f.startswith('亲密度'):
                            try: intimacy = int(f[3:])
                            except: pass
                        elif f and not f.startswith('亲密度') and not (len(fields)==1 and f==fields[0]):
                            bg = f
                    if len(fields) > 1 and not any(f.startswith('亲密度') for f in fields) and not bg:
                        bg = fields[-1] if len(fields) > 1 else ''
                    chars.append({'name': name, 'relation': relation, 'intimacy': intimacy, 'background': bg})
                if chars:
                    updates['new_characters'] = chars
            elif key == '关系变化':
                changes = {}
                for part in val.split('|'):
                    part = part.strip()
                    if '+' in part:
                        n, v = part.rsplit('+', 1)
                        changes[n.strip()] = _safe_int(v)
                    elif '-' in part:
                        n, v = part.rsplit('-', 1)
                        changes[n.strip()] = -_safe_int(v)
                if changes:
                    updates['relation_changes'] = changes
            elif key == '新技能':
                skills = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '没有新技能', '暂无'):
                        continue
                    if '(' in part:
                        name = part.split('(')[0].strip()
                        desc = part[len(name)+1:-1] if part.endswith(')') else ''
                    else:
                        name = part
                        desc = ''
                    if name: skills.append({'name': name, 'level': 1, 'desc': desc})
                if skills:
                    updates['new_skills'] = skills
            elif key == '新物品':
                items = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part:
                        continue
                    if '(' in part:
                        name_qty = part.split('(')[0].strip()
                        desc = part.split('(')[1].rstrip(')') if '(' in part else ''
                    else:
                        name_qty = part
                        desc = ''
                    if 'x' in name_qty:
                        name, qty_str = name_qty.rsplit('x', 1)
                        qty = int(qty_str) if qty_str.isdigit() else 1
                    else:
                        name = name_qty
                        qty = 1
                    items.append({'name': name.strip(), 'qty': qty, 'desc': desc})
                if items:
                    updates['new_items'] = items
            elif key == '消耗物品':
                used = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    if 'x' in part:
                        name, qty_str = part.rsplit('x', 1)
                        qty = int(qty_str) if qty_str.isdigit() else 1
                    else:
                        name = part
                        qty = 1
                    used.append({'name': name.strip(), 'qty': qty})
                if used:
                    updates['consumed_items'] = used
            elif key == '失去物品':
                lost = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    if 'x' in part:
                        name, qty_str = part.rsplit('x', 1)
                        qty = int(qty_str) if qty_str.isdigit() else 1
                    else:
                        name = part
                        qty = 1
                    lost.append({'name': name.strip(), 'qty': qty})
                if lost:
                    updates['lost_items'] = lost
            elif key == '失去技能':
                lost_skills = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    lost_skills.append(part)
                if lost_skills:
                    updates['lost_skills'] = lost_skills
            elif key == '技能升级':
                leveled = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    if '+' in part:
                        name, lv = part.rsplit('+', 1)
                        leveled.append({'name': name.strip(), 'delta': int(lv) if lv.strip().isdigit() else 1})
                    else:
                        leveled.append({'name': part, 'delta': 1})
                if leveled:
                    updates['skill_levels'] = leveled
            elif key == '技能进化':
                evolved = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    if '→' in part:
                        old, new = part.split('→', 1)
                        old = old.strip()
                        new = new.strip()
                        new_name = new.split('(')[0].strip() if '(' in new else new
                        desc = new.split('(')[1].rstrip(')') if '(' in new else ''
                        evolved.append({'old': old, 'new': new_name, 'desc': desc})
                if evolved:
                    updates['skill_evolutions'] = evolved
            elif key not in ('健康','心情','新人物','关系变化','新技能','失去技能','新物品','消耗物品','失去物品','技能升级','技能进化'):
                # Any unknown stat = direct numeric change (e.g., 体力: -5, 生命值: +10)
                try:
                    delta = int(val)
                    if -100 <= delta <= 100:
                        updates.setdefault('stat_changes', {})[key] = delta
                except:
                    pass  # Not a numeric value, skip
    return updates


def _extract_from_narrative(story_text, updates):
    """Fallback: scan narrative text for skill/item patterns, only when status block missed them.
    Tight patterns + blacklist to avoid abstract concepts and junk."""
    import re
    # Skills: 学会了X, 掌握了X, 领悟了X, 觉醒了X, 习得了X, 获得了X能力, X天赋觉醒
    skill_patterns = [
        r'(?:学会了?|掌握了?|领悟了?|觉醒了?|习得了?|修成了?|参悟了?)\s*[「『《]?(.{2,15}?)[」』》]?\s*(?:技能|能力|剑法|刀法|掌法|拳法|功法|心法|秘诀|秘术|法术|术法|神通|奥义|天赋)',
        r'(?:获得了?|得到了?|开启了?)\s*[「『《]?(.{2,15}?)[」』》]?\s*(?:技能|能力|天赋)',
        r'[「『《](.{2,15}?)[」』》]\s*(?:技能|能力|剑法|刀法|功法|心法|天赋)\s*(?:觉醒|领悟|掌握|习得|学会)',
        r'(?:系统提示|面板提示)[：:]\s*(?:获得|领悟|觉醒)\s*[「『《]?(.{2,15}?)[」』》]?\s*(?:技能|能力)',
    ]
    found_skills = set()
    for pat in skill_patterns:
        for m in re.finditer(pat, story_text):
            name = m.group(1).strip()
            if name and len(name) >= 2:
                found_skills.add(name)

    if found_skills:
        existing = {s['name'] for s in updates.get('new_skills', [])}
        for name in found_skills:
            if name not in existing:
                updates.setdefault('new_skills', []).append({'name': name, 'level': 1, 'desc': '剧情中获得'})

    # Items: STRICT patterns — require quantity marker (xN) or physical unit suffix
    # to avoid matching abstract concepts like "信任", "勇气", "情报".
    # Only match: 获得了XxN, 捡到了一把X, 收到了三枚X, 入手了X(N个)
    item_patterns = [
        # Pattern A: explicit quantity 获得了精铁剑x2 / 捡到了银子x5
        r'(?:获得了?|得到了?|捡到了?|收到了?|入手了?|取得了?|拾取了?)\s*(.{1,20}?)x(\d+)',
        # Pattern B: physical unit suffix 捡到了一把铁剑 / 收到了三枚金币 / 找到了一瓶丹药
        r'(?:获得了?|得到了?|捡到了?|收到了?|入手了?|取得了?|拾取了?|发现了?|找到了?)\s*.{0,4}?[把柄枚本件瓶张颗粒块根株袋套卷](.{1,10}?)(?:的|，|。|！|？|$)',
    ]
    found_items = {}
    for pat in item_patterns:
        for m in re.finditer(pat, story_text):
            groups = m.groups()
            if len(groups) == 2 and groups[1] and groups[1].isdigit():
                # Pattern A: name + qty
                name = groups[0].strip()
                qty = int(groups[1])
            else:
                # Pattern B: unit suffix match
                full = m.group(0)
                # Extract name after unit word
                name = groups[-1].strip() if groups[-1] else full.split('了')[1].strip() if '了' in full else ''
                qty = 1
                if not name or len(name) < 2:
                    continue

            # Comprehensive blacklist: abstract concepts, emotions, information
            skip_words = {
                '无','没有','暂无','无新','无特殊','无变化','未获得',
                '信息','消息','线索','情报','回答','回应','答复','答案',
                '机会','可能','时间','力量','勇气','信心','记忆','印象','经验','教训',
                '感觉','灵感','启示','指引','方向','道路','慰藉','安慰',
                '新的','一个','一种','一些','不少','很多','极大','大量',
                '信任','认可','尊重','好感','友谊','情谊','爱情','仇恨','敌意','善意',
                '希望','决心','意志','信念','觉悟','领悟','顿悟','觉醒',
                '帮助','援助','支持','庇护','保护','承诺','誓言','约定',
                '宁静','平静','安宁','安详','放松','解脱','释然','自由',
                '优势','劣势','主动','被动','先机','转机','契机','机遇',
                '关注','注意','重视','青睐','赏识','欣赏','敬佩','崇拜','羡慕',
                '名声','声望','名誉','威信','地位','身份','资格','权限',
                '内心','心灵','精神','灵魂','意识','思维','思想','心智',
                '平静下来','冷静下来','镇定下来','缓和','缓解','减轻',
                '紧张','恐惧','畏惧','害怕','焦虑','不安','担忧','顾虑',
            }
            name = name.strip()
            if not name or len(name) < 2 or len(name) > 20:
                continue
            if name in skip_words:
                continue
            if name.endswith('了') or name.endswith('的') or name.endswith('地'):
                continue

            found_items[name] = found_items.get(name, 0) + qty

    if found_items:
        existing = {i['name'] for i in updates.get('new_items', [])}
        for name, qty in found_items.items():
            if name not in existing:
                updates.setdefault('new_items', []).append({'name': name, 'qty': qty, 'desc': '剧情中获得'})

    # Skill upgrades: 突破了、精进了、提升了、进阶了 + 技能名
    levelup_patterns = [
        r'(?:突破了?|精进了?|提升了?|进阶了?|升级了?|达到了?新境界)\s*(.{2,15}?)(?:的|，|。|！|？|$)',
        r'(.{2,15}?)(?:突破|精进|提升|进阶|升级)到(?:了?)(?:第?(\d+)[层级]|新境界)',
    ]
    for pat in levelup_patterns:
        for m in re.finditer(pat, story_text):
            name = m.group(1).strip()
            if name and len(name) >= 2 and name not in ('自己','实力','修为','境界','能力','技能'):
                # Only add if not already in skill_levels
                existing_levels = {(s['name'] if isinstance(s, dict) else s) for s in updates.get('skill_levels', [])}
                if name not in existing_levels:
                    updates.setdefault('skill_levels', []).append({'name': name, 'delta': 1})

    # Skill evolution: 进化为、蜕变为、升华 + 旧技能→新技能
    evo_pattern = r'(.{2,10}?)(?:进化|蜕变|升华)为\s*(.{2,15}?)(?:的|，|。|！|？|$)'
    existing_evos = {(e.get('old','') if isinstance(e, dict) else e) for e in updates.get('skill_evolutions', [])}
    for m in re.finditer(evo_pattern, story_text):
        old, new = m.group(1).strip(), m.group(2).strip()
        if old and new and old not in existing_evos:
            updates.setdefault('skill_evolutions', []).append({'old': old, 'new': new, 'desc': '剧情中进化'})

    return updates


def cleanup_old():
    now = time.time()
    for d in [QUEUE_DIR, RESP_DIR]:
        for f in d.glob('*.json'):
            if now - f.stat().st_mtime > 1800:
                f.unlink(missing_ok=True)


@app.route('/import-settings', methods=['POST'])
def import_settings():
    """Multi-pass precise extraction: skeleton → focused detail → verification → narrative DNA."""
    if not API_KEY:
        return jsonify({'ok': False, 'error': '请先配置API'})
    try:
        data = request.get_json(force=True)
        text = data.get('text', '')
        if not text or len(text) < 50:
            return jsonify({'ok': False, 'error': '文档内容太短，至少需要50字'})
    except:
        return jsonify({'ok': False, 'error': '无效的请求数据'})

    text_preview = text[:20000]  # Cap at 20k chars for extraction

    try:
        # === Phase 1: Structure Scan ===
        app.logger.info('Import Phase 1: Structure scan')
        structure_prompt = f"""你是小说文本分析专家。阅读以下文档，仅提取**明确存在**的信息结构。

文档内容：
---
{text_preview[:8000]}
---

以纯JSON返回（不要markdown），格式：
{{
  "hasProtagonist": true/false,  // 是否有明确的主角
  "protagonistName": "主角姓名（文档中明确出现的）",
  "hasWorldBuilding": true/false,  // 是否有世界观描写
  "hasPowerSystem": true/false,  // 是否有能力/修炼体系
  "hasFactions": true/false,  // 是否有势力/组织
  "hasMajorLocations": true/false,  // 是否有重要地点
  "genreClues": ["从文中提取的类型线索，如修炼、科技、魔法等关键词"],
  "narrativeStyle": "叙事人称和风格（如：第三人称客观/第一人称内心独白/上帝视角多线叙事等）",
  "documentType": "完整小说/章节片段/设定集/大纲"
}}

严格原则：文档里没有的就填false/null，禁止推测和编造。"""
        struct_raw = call_deepseek(structure_prompt, max_tokens=500, temperature=0, model='deepseek-chat')
        structure = _safe_json(struct_raw, {})

        # === Phase 2: Focused Extraction ===
        app.logger.info('Import Phase 2: Focused extraction')
        result = {}

        # 2a: Genre + World
        world_prompt = f"""你是小说设定提取器。从以下文档中提取**严格基于原文**的世界观信息。

文档：
---
{text_preview[:10000]}
---

以纯JSON返回：
{{
  "genre": "从[东方玄幻/仙侠修真/西方魔幻/科幻末世/都市异能/重生穿越/游戏异界/悬疑灵异/历史架空/武侠江湖/大千世界]中选最匹配的，都不匹配则自定义（不超过10字）",
  "worldName": "世界名称（原文提到的，不超过30字，没提到留空）",
  "world": "世界观概述（100-300字，只写原文明确描述的内容，不编造）",
  "era": "时代背景（50-100字，只写原文提到的）",
  "locations": ["地点名称：原文中对该地点的描述", ...],
  "factions": ["势力名（立场）：原文中的描述", ...],
  "powerSystem": "原文中的能力/修炼体系描述，没有则留空"
}}

铁律：每个字段只能使用文档中**明确出现**的信息。
文档没提到的 → 空字符串或空数组。严禁推理、脑补、编造。"""
        world_raw = call_deepseek(world_prompt, max_tokens=1500, temperature=0, model='deepseek-chat')
        world_data = _safe_json(world_raw, {})
        result.update({k: world_data.get(k, '') for k in ['genre','worldName','world','era','powerSystem']})
        result['locations'] = world_data.get('locations', [])
        result['factions'] = world_data.get('factions', [])

        # 2b: Protagonist (only if document has one)
        if structure.get('hasProtagonist'):
            char_prompt = f"""你是小说角色分析器。从以下文档中提取**主角**的设定，只提取文档中明确描述的内容。

文档：
---
{text_preview[:10000]}
---

主角是：{structure.get('protagonistName', '文档中的主要人物')}

以纯JSON返回：
{{
  "name": "主角姓名",
  "age": 数字或null（没提到留null）,
  "sex": "男/女/其他（没提到留空）",
  "personality": "性格描述（只提取原文明确描写的性格特征，50-150字，没提到留空）",
  "oneLine": "一句话定位（不超过80字，必须基于原文，没明确信息留空）",
  "appearance": "外貌描述（只提取原文描写的，50-100字，没提到留空）",
  "background": "身世背景（只提取原文交待的，100-300字，没提到留空）",
  "ability": "能力设定（只提取原文写明的能力/天赋，50-200字，没提到留空）",
  "goal": "目标/动机（只提取原文明确的，20-80字，没提到留空）"
}}

铁律：每个字段只使用文档中**明确出现**的信息。没提到的留空字符串，禁止编造。"""
            char_raw = call_deepseek(char_prompt, max_tokens=1200, temperature=0, model='deepseek-chat')
            char_data = _safe_json(char_raw, {})
            result.update({k: char_data.get(k, '') for k in ['name','age','sex','personality','oneLine','appearance','background','ability','goal']})
        else:
            # Document has no protagonist → leave character fields empty
            for k in ['name','personality','oneLine','appearance','background','ability','goal']:
                result[k] = ''
            result['age'] = 22
            result['sex'] = '男'

        # === Phase 3: Verification (cross-check) ===
        app.logger.info('Import Phase 3: Verification')
        verify_prompt = f"""你是严谨的校对者。以下是AI从小说中提取的设定，请逐条检查是否与原文一致。

原文（部分）：
---
{text_preview[:6000]}
---

提取的设定：
- 类型: {result.get('genre','')}
- 世界: {result.get('world','')}
- 背景: {result.get('era','')}
- 地点: {result.get('locations',[])}
- 势力: {result.get('factions',[])}
- 能力: {result.get('powerSystem','')}
- 主角: {result.get('name','')} - {result.get('background','')}

请检查：
1. 是否有原文没有、但被编造出来的内容？如果有，列出需要删除的。
2. 是否有原文明确提到、但被遗漏的重要内容？如果有，列出需要补充的。
3. 各项描述是否符合原文事实？

以纯JSON返回修正建议（没有问题的字段留空）：
{{
  "corrections": "需要修正的具体内容（逐条列出），没有则写'无需修正'",
  "additions": "需要补充的遗漏内容，没有则写''"
}}"""
        verify_raw = call_deepseek(verify_prompt, max_tokens=600, temperature=0, model='deepseek-chat')
        verify_data = _safe_json(verify_raw, {})
        corrections = verify_data.get('corrections', '')
        additions = verify_data.get('additions', '')

        # If verification found corrections, do a final fix pass
        if corrections and corrections != '无需修正' and len(corrections) > 3:
            fix_prompt = f"""根据以下修正建议，重新输出正确的设定JSON。

原始设定：
{json.dumps(result, ensure_ascii=False, indent=2)}

修正建议：
{corrections}

遗漏补充：
{additions}

输出修正后的完整JSON（只输出JSON，不要任何解释）："""
            fix_raw = call_deepseek(fix_prompt, max_tokens=1500, temperature=0, model='deepseek-chat')
            fixed = _safe_json(fix_raw, result)
            result = fixed

        # === Phase 4: Narrative DNA ===
        app.logger.info('Import Phase 4: Narrative DNA')
        style_prompt = f"""你是文学风格分析师。请阅读以下文档前2000字，精确提取叙事风格特征。

文档开头：
---
{text_preview[:2000]}
---

以纯JSON返回：
{{
  "perspective": "叙事人称（第一人称/第三人称限知/第三人称全知/多视角切换）",
  "tone": "语气基调（选1-2个词：沉郁/热血/幽默/诗意/冷峻/悬疑/平实/华丽/简洁/细腻）",
  "tempo": "节奏特征（快节奏/慢节奏/张弛交替）",
  "sentenceSamples": ["原文中3个最典型的句式样例，每个20-40字"],
  "openingTechnique": "开篇手法（倒叙/平铺直述/悬念钩子/场景切入/对话开场）",
  "detailDensity": "描写密度（细腻铺陈/简洁利落/中等）"
}}

只提取文档前2000字中能**明确判断**的风格特征，不确定的字段填空字符串。"""
        style_raw = call_deepseek(style_prompt, max_tokens=500, temperature=0, model='deepseek-chat')
        style_data = _safe_json(style_raw, {})
        result['narrativeStyle'] = style_data

        # === Phase 5: Plot Node Extraction (for 深度模式) ===
        app.logger.info('Import Phase 5: Plot nodes')
        nodes_prompt = f"""你是小说结构分析师。请从以下文档中提取**关键剧情节点**。

文档（前12000字）：
---
{text_preview[:12000]}
---

以纯JSON返回剧情节点列表。每个节点包含：在原文中出现的大致位置（第几章或什么阶段）、关键事件简述、涉及的主要人物。
如果没有足够信息判断剧情走向，返回空数组。

格式：
[
  {{"position": "开头/第1章", "event": "关键事件简述（30字以内）", "characters": ["人物1", "人物2"]}},
  ...
]

铁律：只提取原文明确描述的事件，不确定的不要编造。最多提取10个节点。"""
        nodes_raw = call_deepseek(nodes_prompt, max_tokens=1500, temperature=0, model='deepseek-chat')
        nodes_data = _safe_json(nodes_raw, [])
        if not isinstance(nodes_data, list):
            nodes_data = []
        result['plotNodes'] = nodes_data[:10]

        app.logger.info(f'Import complete: {len(json.dumps(result, ensure_ascii=False))} chars')
        return jsonify({'ok': True, 'data': result})

    except json.JSONDecodeError:
        return jsonify({'ok': False, 'error': 'AI返回格式异常，请稍后重试'})
    except Exception as e:
        app.logger.error(f'Import settings failed: {e}')
        return jsonify({'ok': False, 'error': f'解析失败：{str(e)[:80]}'})


def _build_snapshot(story_text, status_updates, player_data):
    """Build a scene continuity snapshot from parsed state data (no AI dependency)."""
    lines = []

    # Current location
    loc = status_updates.get('current_location', '')
    if loc:
        lines.append(f'地点：{loc}')

    # Present characters (from relations and new characters)
    chars = []
    relations = player_data.get('relations', {}) if isinstance(player_data, dict) else {}
    if relations:
        for name, intimacy in relations.items():
            if name not in chars and intimacy != 0:
                chars.append(name)
    new_chars = status_updates.get('new_characters', [])
    for c in new_chars:
        name = c.get('name', '') if isinstance(c, dict) else str(c)
        if name and name not in chars and name != '无':
            chars.append(name)
    if chars:
        lines.append(f'在场人物：{"、".join(chars[:8])}')

    # Held items
    items = player_data.get('items', []) if isinstance(player_data, dict) else []
    if items:
        item_names = [i.get('name', str(i)) if isinstance(i, dict) else str(i) for i in items[:6]]
        if item_names:
            lines.append(f'持有物品：{"、".join(item_names)}')

    # What just happened (last 250 chars, clean sentence)
    tail = story_text[-250:].strip()
    for sep in '。！？':
        idx = tail.rfind(sep)
        if idx > 50:
            tail = tail[idx+1:].strip()
            break
    if tail:
        lines.append(f'刚发生：{tail}')

    return '\n'.join(lines) if lines else ''




if __name__ == '__main__':
    threading.Thread(target=lambda: (time.sleep(300), cleanup_old()), daemon=True).start()
    print(f'[Bridge] Starting on http://localhost:8765  (film-import v{_FILM_IMPORT_VERSION})', flush=True)
    app.run(host='127.0.0.1', port=8765, debug=False, threaded=True)
