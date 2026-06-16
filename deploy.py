"""
Deploy helper: starts Flask + ngrok tunnel for public access.
Usage: python deploy.py
No source files are modified.
"""
import sys, os, threading, time, subprocess, json, urllib.request

os.chdir(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, '.')

print('[deploy] Starting Flask server...')

def run_flask():
    from ai_server import app
    app.run(host='127.0.0.1', port=8765, debug=False, threaded=True)

t = threading.Thread(target=run_flask, daemon=True)
t.start()
time.sleep(2)  # Wait for Flask to boot

# Find ngrok executable
ngrok_path = None
candidates = [
    os.path.expanduser('~/AppData/Local/ngrok/ngrok.exe'),
    os.path.expanduser('~/.ngrok2/bin/ngrok'),
    os.path.expanduser('~/.ngrok/bin/ngrok'),
]
for c in candidates:
    if os.path.exists(c):
        ngrok_path = c
        break

if not ngrok_path:
    print('[deploy] ERROR: Cannot find ngrok binary. Install ngrok first.')
    sys.exit(1)

print(f'[deploy] Using ngrok: {ngrok_path}')
print('[deploy] Creating ngrok tunnel...')

# Start ngrok as a background process
ngrok_proc = subprocess.Popen(
    [ngrok_path, 'http', '8765', '--log=stdout'],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    text=True, creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == 'win32' else 0
)

# Wait for tunnel URL to appear in ngrok output
url = None
start = time.time()
while time.time() - start < 30:
    line = ngrok_proc.stdout.readline()
    if not line:
        time.sleep(0.1)
        continue
    print(line.rstrip())
    if 'url=' in line and 'https://' in line:
        # Extract URL from ngrok log line
        for part in line.split():
            if part.startswith('url=https://'):
                url = part[4:]
                break
    if url:
        break

if url:
    print()
    print('=' * 50)
    print(f'  PUBLIC URL: {url}')
    print('=' * 50)
    print()
    print('Share this URL to let others access your game.')
    print('Keep this window open. Press Ctrl+C to stop.')
    print()
else:
    print('[deploy] ERROR: Could not get ngrok URL. Check logs above.')
    ngrok_proc.terminate()
    sys.exit(1)

# Keep alive
try:
    while True:
        time.sleep(3600)
except KeyboardInterrupt:
    print('\n[deploy] Shutting down...')
    ngrok_proc.terminate()
