"""File/path utilities and cleanup."""
import os, sys, time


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


def cleanup_old(queue_dir, resp_dir):
    """Remove JSON files older than 30 minutes from queue/response dirs."""
    now = time.time()
    for d in [queue_dir, resp_dir]:
        if d is None:
            continue
        for f in d.glob('*.json'):
            if now - f.stat().st_mtime > 1800:
                f.unlink(missing_ok=True)
