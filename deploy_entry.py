#!/usr/bin/env python3
"""命运之书 · 云服务器部署入口
=================================
区别于 ai_server.py（桌面本地版）和 launch.py（Windows 桌面启动器）：
  - 禁用看门狗心跳（服务器应 7×24 在线）
  - 监听 0.0.0.0 接受外网请求
  - 使用 waitress 生产级 WSGI 服务器（Windows 兼容）

用法（服务器上）：
  python deploy_entry.py
=================================
"""
import sys
import os

# ---- 确保能找到原项目的所有模块 ----
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)

print('=' * 48)
print('  命运之书 · Destiny Book  (云部署版)')
print('=' * 48)
print()

# ---- 导入原服务的 Flask app ----
print('[Deploy] Loading AI server module...')
import ai_server  # noqa: E402  注册所有路由、加载配置

# ---- 禁用心跳看门狗 ----
# 桌面版的心跳检测会在浏览器关闭 120 秒后自动退出进程，
# 云服务器上不存在"浏览器关闭"的概念，必须永久禁用。
ai_server.last_heartbeat = float('inf')
print('[Deploy] Heartbeat watchdog DISABLED (cloud mode)')

# ---- 屏蔽危险端点 ----
# /shutdown 端点会直接杀死服务器进程，公网暴露极危险。
# Flask 路由匹配是"先注册胜出"，不能通过再注册一条同 URL 路由来覆盖。
# 必须直接替换 Flask view_functions 字典中的函数对象。
from flask import jsonify  # noqa: E402
if 'shutdown' in ai_server.app.view_functions:
    ai_server.app.view_functions['shutdown'] = lambda: (
        jsonify({'ok': False, 'error': 'shutdown disabled in cloud deploy mode'}),
        403
    )
# 同时屏蔽 /heartbeat —— 前端 JS 的心跳请求会覆盖 last_heartbeat，
# 导致看门狗在用户关闭页面 120 秒后杀死进程。
if 'heartbeat' in ai_server.app.view_functions:
    ai_server.app.view_functions['heartbeat'] = lambda: jsonify({'ok': True})
print('[Deploy] /shutdown + /heartbeat endpoints PATCHED (cloud mode)')

# ---- 校验关键路径 ----
print(f'[Deploy] Project root: {ai_server.ROOT}')
print(f'[Deploy] HTML path   : {ai_server.HTML_PATH}')
for p in [ai_server.QUEUE_DIR, ai_server.RESP_DIR]:
    p.mkdir(parents=True, exist_ok=True)
    print(f'[Deploy] Data dir    : {p}')

# ---- 打印安全提醒 ----
print()
print('!' * 48)
print('  安全提醒')
print('!' * 48)
print(f'  /shutdown  端点对外暴露 — 任何访客可关闭服务器')
print(f'  /api-config 端点允许访客修改 API Key（仅存内存）')
print(f'  /test      端点暴露项目基本信息')
print(f'  如需加固，建议在前端 nginx/IIS 过滤这些路径')
print()

# ---- 启动生产服务器 ----
PORT = 8765
try:
    from waitress import serve
    print(f'[Deploy] Starting on http://0.0.0.0:{PORT}  (waitress)')
    print(f'[Deploy] Access from internet:  http://<your-ip>:{PORT}')
    print(f'[Deploy] Press Ctrl+C to stop.\n')
    serve(ai_server.app, host='0.0.0.0', port=PORT)
except ImportError:
    print('[Warn] waitress 未安装，降级为 Flask 内置开发服务器')
    print('[Warn] 开发服务器不适用于生产环境，建议: pip install waitress\n')
    ai_server.app.run(host='0.0.0.0', port=PORT, debug=False, threaded=True)
