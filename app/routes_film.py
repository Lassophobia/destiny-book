"""Film/TV world import — extracts settings from known IPs using DeepSeek."""
import json
from flask import request, jsonify
from .utils import _safe_json

# Version marker — bump whenever _safe_json or import logic changes
_FILM_IMPORT_VERSION = '2025-06-11-v4'


def register(app, call_deepseek, API_KEY):
    """Register the /import-film route. Called from ai_server.py."""

    @app.route('/import-film', methods=['POST'])
    def import_film():
        if not API_KEY:
            return jsonify({'ok': False, 'error': '请先配置API'})
        try:
            data = request.get_json(force=True)
            film_name = data.get('name', '').strip()
            if not film_name or len(film_name) < 2:
                return jsonify({'ok': False, 'error': '请输入影视作品名称'})
            # If an exact_name is provided (from candidate selection), force single-work mode
            exact_name = data.get('exact_name', '').strip()
        except:
            return jsonify({'ok': False, 'error': '无效的请求数据'})

        app.logger.info(f'Film import: {film_name} exact_name={exact_name or "(none)"}')

        # Use exact_name for display/search if provided
        display_name = exact_name or film_name

        # ── Prompt: detect ambiguity first ──
        if exact_name:
            # User picked a specific work — skip ambiguity check, go straight to full extraction
            prompt = _build_full_prompt(exact_name)
        else:
            prompt = _build_ambiguity_prompt(film_name)

        try:
            content = call_deepseek(prompt, max_tokens=4000, temperature=0.5, json_mode=True)
            app.logger.info(f'Film response: {len(content)} chars')
            result = _safe_json(content)
        except Exception as e:
            app.logger.error(f'Film call failed: {e}')
            return jsonify({'ok': False, 'error': f'AI调用失败：{str(e)[:80]}'})

        if not result:
            app.logger.error(f'Film parse failed. Raw ({len(content)} chars): {content[:400]}')
            # Write raw AI response to error log for inspection
            import os, time as _time
            log_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'film_error.log')
            with open(log_path, 'w', encoding='utf-8') as _lf:
                _lf.write(f'=== {_time.strftime("%Y-%m-%d %H:%M:%S")} | Film: {film_name} | exact: {exact_name or "none"} ===\n')
                _lf.write(content)
                _lf.write('\n=== END ===\n')
            raw_preview = content[:600].replace('\n', ' ')
            return jsonify({'ok': False, 'error': 'AI 返回的数据未能正确解析。请重试一次——通常第二次就能成功。如果持续失败，可能是 AI 对这部作品不熟悉，试试输入更具体的名称。'})

        # ── Handle ambiguous IP — return candidates for user to choose ──
        if result.get('ambiguous') and not exact_name:
            candidates = result.get('candidates', [])
            if not candidates:
                return jsonify({'ok': False, 'error': 'AI未能识别该作品的任何版本，请尝试更具体的名称'})
            # Sort by confidence: high → medium → low
            conf_order = {'high': 0, 'medium': 1, 'low': 2}
            candidates.sort(key=lambda c: conf_order.get(c.get('confidence', 'medium'), 1))
            return jsonify({'ok': True, 'data': {
                'ambiguous': True,
                'candidates': candidates,
                'query': film_name,
            }})

        # ── Single work — normal flow ──
        # Reliability note
        rel = result.get('reliability', 'medium')
        if rel == 'low':
            result['note'] = '⚠ AI对这部作品了解有限，设定大量基于推测，强烈建议手动校对。'
        elif rel == 'medium':
            result['note'] = 'AI对这部作品有大致的了解，部分设定基于推断。建议手动检查关键剧情相关设定。'
        else:
            result['note'] = 'AI对这部作品较为熟悉，设定准确度较高。'

        result['query'] = display_name
        return jsonify({'ok': True, 'data': result})

    return import_film


def _build_ambiguity_prompt(film_name):
    """Prompt that detects whether a name is ambiguous (multiple works use the same name).
    Returns either a candidate list or full settings."""
    return f"""你是影视设定提炼专家。用户输入了「{film_name}」，想基于它创建文字冒险游戏。

⚠ 你的首要任务：判断「{film_name}」是否指向单一明确的影视/游戏/小说作品。

如果该名称同时指向多部**世界观不同、主角不同、剧情不同**的独立作品（如"奥特曼""Fate""最终幻想""西游记""高达"），你必须返回候选列表而非完整设定。
判断标准：不同作品的主要角色不同 = 不同作品。同一作品的不同季/剧场版不算（如"鬼灭之刃 无限列车"与"鬼灭之刃"是同一作品）。

——
情况A：名称明确指向单一作品（如"三体""进击的巨人""鬼灭之刃""哈利波特""甄嬛传"）
——
返回严格JSON（不要markdown代码块）：
{{
  "reliability": "high|medium|low",
  "beginning": {{
    "world_desc": "开篇世界观概述（100-200字）",
    "era": "时代背景",
    "locations": "核心地点，每行一个（地名——简短描述）",
    "factions": "核心势力，每行一个（势力名（立场）：简介）",
    "power_system": "力量/能力体系（50-100字）",
    "protagonist_options": [
      {{"name":"原作真主角（必须）","age":0,"sex":"男或女","personality":"性格","appearance":"外貌","background":"背景","ability":"能力","goal":"目标","one_line":"人设"}},
      {{"name":"可选角色","age":0,"sex":"男或女","personality":"性格","appearance":"外貌","background":"背景","ability":"能力","goal":"目标","one_line":"人设"}}
    ],
    "plot_nodes": ["节点1","节点2","...10-15个按时序"]
  }},
  "ending": {{
    "world_desc": "结局后世界状态（100-200字）",
    "era": "结局后时代背景",
    "locations": "结局后剩余核心地点，每行一个",
    "factions": "结局后存在的势力，每行一个",
    "power_system": "结局后力量体系（50-100字）",
    "protagonist_options": [
      {{"name":"原作真主角","age":0,"sex":"男或女","personality":"结局后性格","appearance":"外貌","background":"结局后背景","ability":"能力","goal":"目标","one_line":"人设"}}
    ]
  }}
}}
beginning主角3-5个，first必须是原作真主角；如果只有一个主角就列他再加1-2个重要配角。ending主角3-6个，first必须是开篇主角。ending不填plot_nodes。不确定的写"不详"。

——
情况B：名称指向多部独立作品且用户未指定具体哪一部
——
返回：
{{
  "ambiguous": true,
  "candidates": [
    {{"name":"完整作品名称（含年份）","confidence":"high|medium|low","note":"一句话说明独特之处"}}
  ]
}}
列出你能想到的全部主要独立作品（≥4个）。confidence表示你对该作品了解的详细程度。
high=非常熟悉可做完整设定；medium=大致了解可做基本设定；low=仅有模糊印象。
"""


def _build_full_prompt(film_name):
    """Prompt for a specific, unambiguous work — full setting extraction."""
    return f"""你是影视设定提炼专家。用户想基于「{film_name}」创建一个文字冒险游戏。
关键在于：用户要扮演的是原作的真正主角。protagonist_options的第一个必须、一定是原作主角。

返回严格JSON（不要markdown代码块）：
{{
  "reliability": "high|medium|low",
  "beginning": {{
    "world_desc": "开篇世界观概述（100-200字）",
    "era": "时代背景",
    "locations": "核心地点，每行一个（地名——简短描述）",
    "factions": "核心势力，每行一个（势力名（立场）：简介）",
    "power_system": "力量/能力体系（50-100字）",
    "protagonist_options": [
      {{"name":"原作真主角（必须）","age":0,"sex":"男或女","personality":"性格","appearance":"外貌","background":"背景","ability":"能力","goal":"目标","one_line":"人设"}},
      {{"name":"可选角色","age":0,"sex":"男或女","personality":"性格","appearance":"外貌","background":"背景","ability":"能力","goal":"目标","one_line":"人设"}}
    ],
    "plot_nodes": ["节点1","节点2","...10-15个按时序"]
  }},
  "ending": {{
    "world_desc": "结局后世界状态（100-200字）",
    "era": "结局后时代背景",
    "locations": "结局后剩余核心地点，每行一个",
    "factions": "结局后存在的势力，每行一个",
    "power_system": "结局后力量体系（50-100字）",
    "protagonist_options": [
      {{"name":"原作真主角","age":0,"sex":"男或女","personality":"结局后性格","appearance":"外貌","background":"结局后背景","ability":"能力","goal":"目标","one_line":"人设"}}
    ]
  }}
}}
beginning主角3-5个。first必须是原作真主角（users要扮演的就是他）；如果原作只有一个主角，就列他一个再加1-2个重要配角。ending主角3-6个，first必须是原作真主角（开篇主角），已死亡角色可不列。ending不填plot_nodes。不确定的写"不详"。
"""
