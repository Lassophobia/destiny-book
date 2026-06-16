"""命运之书 · 启动器
Dev mode: 子进程启动 ai_server.py（崩溃可自动重启，输出可见）
打包模式: 线程启动（PyInstaller 兼容）
双击运行 → 启动服务器 → 打开浏览器 → 浏览器关闭时自动退出
"""
import subprocess, time, sys, os, webbrowser, atexit, urllib.request, threading

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SERVER_SCRIPT = os.path.join(SCRIPT_DIR, 'ai_server.py')
SERVER_URL = 'http://localhost:8765'

# Resolve marker file location
if getattr(sys, 'frozen', False):
    import tempfile
    ROOT = os.path.join(tempfile.gettempdir(), 'destiny-book')
    os.makedirs(ROOT, exist_ok=True)
else:
    ROOT = SCRIPT_DIR

SHUTDOWN_MARKER = os.path.join(ROOT, '.graceful_shutdown')

# Clean stale marker
if os.path.exists(SHUTDOWN_MARKER):
    os.remove(SHUTDOWN_MARKER)

proc = None
_thread_server = None


def cleanup():
    global proc, _thread_server
    if proc and proc.poll() is None:
        print('Stopping server...')
        proc.terminate()
        try: proc.wait(timeout=3)
        except: proc.kill()
        print('Server stopped.')
    if os.path.exists(SHUTDOWN_MARKER):
        os.remove(SHUTDOWN_MARKER)

atexit.register(cleanup)


def _start_subprocess():
    """Dev mode: start ai_server.py as a subprocess with stdout detection.
    Reads Flask output in real-time and detects when the server is ready,
    avoiding slow HTTP polling that often times out on Windows."""
    global proc
    print('Starting AI server (subprocess)...')
    proc = subprocess.Popen(
        [sys.executable, SERVER_SCRIPT],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1
    )

    ready = threading.Event()

    def _reader():
        for line in proc.stdout:
            sys.stdout.write(line)
            sys.stdout.flush()
            if 'Running on http://' in line:
                ready.set()

    t = threading.Thread(target=_reader, daemon=True)
    t.start()

    print('Waiting for server...', end='', flush=True)
    if ready.wait(timeout=30):
        print('[ready]', flush=True)
    else:
        print(' timeout, opening anyway.', flush=True)


def _start_thread():
    """Frozen mode: import and start Flask in a daemon thread."""
    import logging
    log = logging.getLogger('werkzeug')
    log.setLevel(logging.ERROR)

    import ai_server
    print('Starting AI server (thread)...')

    t = threading.Thread(
        target=lambda: ai_server.app.run(
            host='127.0.0.1', port=8765,
            debug=False, threaded=True, use_reloader=False,
        ),
        daemon=True,
    )
    t.start()

    print('Waiting for server...', end='', flush=True)
    for _ in range(60):
        time.sleep(0.5)
        try:
            urllib.request.urlopen(SERVER_URL + '/health', timeout=1)
            print(' ready')
            break
        except:
            print('.', end='', flush=True)
    else:
        print('\n错误：服务启动超时')
        sys.exit(1)


def _open_browser():
    """Open the app in a standalone browser window (no URL bar)."""
    print(f'Opening {SERVER_URL}')
    browser = None
    for p in [
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    ]:
        if os.path.exists(p):
            browser = p
            break
    if browser:
        subprocess.Popen([browser, f'--app={SERVER_URL}', '--window-size=1280,900'])
    else:
        webbrowser.open(SERVER_URL)


def _wait_for_shutdown():
    """Block until server exits, then decide whether to restart."""
    global proc
    # Send initial heartbeat
    time.sleep(1)
    try:
        req = urllib.request.Request(SERVER_URL + '/heartbeat', method='POST')
        urllib.request.urlopen(req, timeout=3)
    except:
        pass

    # Subprocess mode: monitor process, auto-restart on crash
    if proc:
        while True:
            ret = proc.poll()
            if ret is None:
                time.sleep(2)
                continue
            if os.path.exists(SHUTDOWN_MARKER):
                print('Graceful shutdown detected. Server stopped by user.')
                os.remove(SHUTDOWN_MARKER)
                return
            print(f'Server stopped unexpectedly (exit {ret}), auto-restarting...')
            proc = subprocess.Popen(
                [sys.executable, SERVER_SCRIPT],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True, bufsize=1
            )
            ready = threading.Event()
            def _rdr():  # noqa: E306
                for line in proc.stdout:
                    sys.stdout.write(line); sys.stdout.flush()
                    if 'Running on http://' in line: ready.set()
            threading.Thread(target=_rdr, daemon=True).start()
            if ready.wait(timeout=15):
                print('Server restarted successfully.')
            else:
                print('Restart attempt failed, will retry...')

    # Thread mode: just wait for shutdown marker
    else:
        try:
            while True:
                time.sleep(2)
                if os.path.exists(SHUTDOWN_MARKER):
                    print('Graceful shutdown detected. Server stopped by user.')
                    os.remove(SHUTDOWN_MARKER)
                    return
        except KeyboardInterrupt:
            print('\n用户中断')


def main():
    print('=' * 32)
    print('  命运之书 · Destiny Book')
    if getattr(sys, 'frozen', False):
        print('  (打包模式)')
    else:
        print('  (开发模式)')
    print('=' * 32)
    print()

    if getattr(sys, 'frozen', False):
        _start_thread()
    else:
        _start_subprocess()

    _open_browser()
    print('Running. Close browser tab to stop server.')
    print('(CMD窗口将自动关闭)')
    _wait_for_shutdown()
    print('命运之书已关闭。')
    sys.exit(0)


if __name__ == '__main__':
    main()
