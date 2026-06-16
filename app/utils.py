"""Compatibility layer — re-exports from specialized modules."""
import json, os, sys, time, re, logging
import functools
import requests as req_lib

# ── Logger factory ──
def get_log(name):
    return logging.getLogger(f'ai_server.{name}')

# ── JSON parsing (from app.json_safe) ──
from .json_safe import _safe_json, _escape_string_newlines

# ── File utilities (from app.file_utils) ──
from .file_utils import _get_root, _get_html_path, cleanup_old

# ── Shared state (set by ai_server.py at startup) ──
ROOT = ''
HTML_PATH = ''
QUEUE_DIR = None
RESP_DIR = None


def retry_on_transient(max_retries=4, base_delay=2.0):
    """Decorator: retry on transient HTTP/network errors with exponential backoff.
    
    Retries on: HTTP 429, 500, 502, 503; Timeout; ConnectionError.
    """
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            last_error = None
            for attempt in range(max_retries + 1):
                try:
                    return func(*args, **kwargs)
                except req_lib.exceptions.Timeout:
                    if attempt < max_retries:
                        time.sleep(base_delay * (attempt + 1))
                        last_error = Exception(f'请求超时 (retry {attempt+1}/{max_retries})')
                        continue
                    raise Exception('API请求超时（120秒）')
                except req_lib.exceptions.ConnectionError:
                    if attempt < max_retries:
                        time.sleep(base_delay * 1.5)
                        last_error = Exception(f'连接失败 (retry {attempt+1}/{max_retries})')
                        continue
                    raise Exception('无法连接到API服务器')
            raise last_error or Exception('API调用失败')
        return wrapper
    return decorator
