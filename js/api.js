// ============================
// Unified API client
// ============================
// All fetch calls go through this module for consistent
// error handling, timeout, and JSON parsing.

import { UIManager } from './ui_manager.js';

export const API = {
  // Per-endpoint timeout config (ms)
  _timeouts: {
    '/story': 120000,
    '/import-settings': 120000,
    '/import-film': 60000,
    '/generate': 60000,
    '/evaluate-choice': 30000,
    '/player-layout': 30000,
    '/config': 15000,
    '/token-usage': 5000,
    '/story-modes': 5000,
    '/health': 3000,
    '/heartbeat': 3000,
    '/shutdown': 5000,
    _default: 15000,
  },

  _getTimeout(url) {
    for (const [key, ms] of Object.entries(this._timeouts)) {
      if (url.startsWith(key)) return ms;
    }
    return this._timeouts._default;
  },

  async _request(method, url, body, opts = {}) {
    const timeout = opts.timeout || this._getTimeout(url);
    const silent = opts.silent || false;
    const raw = opts.raw || false;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const fetchOpts = {
        method,
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
      };
      if (body !== undefined) {
        fetchOpts.body = JSON.stringify(body);
      }

      const resp = await fetch(url, fetchOpts);
      clearTimeout(timer);

      if (raw) return resp;

      const data = await resp.json();

      if (!resp.ok) {
        throw new Error(data.error || `服务器错误 (${resp.status})`);
      }

      if (data.ok === false) {
        throw new Error(data.error || data.code || '未知错误');
      }

      return data;
    } catch (e) {
      clearTimeout(timer);
      if (e.name === 'AbortError') {
        const msg = `请求超时（${Math.round(timeout / 1000)}秒）`;
        if (!silent && typeof UIManager !== 'undefined') {
          UIManager.toast(msg, 'error');
        }
        throw new Error(msg);
      }
      // Network errors (not JSON parse or API errors)
      if (e.message === 'Failed to fetch' || e.message.includes('NetworkError')) {
        const msg = '无法连接到AI服务，请检查服务器是否启动';
        if (!silent && typeof UIManager !== 'undefined') {
          UIManager.toast(msg, 'error');
        }
        throw new Error(msg);
      }
      if (!silent && typeof UIManager !== 'undefined' && e.message) {
        UIManager.toast(e.message, 'error');
      }
      throw e;
    }
  },

  post(url, body, opts) {
    return this._request('POST', url, body, opts);
  },

  get(url, opts) {
    return this._request('GET', url, undefined, opts);
  },

  /** Non-JSON POST (e.g., form data) */
  postRaw(url, body, opts) {
    return this._request('POST', url, body, { ...opts, raw: true });
  },
};
