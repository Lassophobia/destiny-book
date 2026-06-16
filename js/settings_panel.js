// ============================
// SETTINGS PANEL
// ============================

import { GameEngine } from './game_engine.js';
import { UIManager } from './ui_manager.js';

export const SettingsPanel = {
  _backup: null,
  _theme: 'gold',

  init() {
    this._theme = localStorage.getItem('if-theme') || 'gold';
    this.selectTheme(this._theme, true);
    const lh = localStorage.getItem('if-line-height');
    const pd = localStorage.getItem('if-padding');
    const fs = localStorage.getItem('if-font-size');
    if (lh) document.getElementById('story-content').style.lineHeight = lh;
    if (pd) document.getElementById('story-content').style.padding = pd + 'px 24px';
    if (fs) document.getElementById('story-content').style.fontSize = fs + 'px';
    this._restoreFonts();
    this._restoreOpacity();
  },

  open() {
    if (!GameEngine.state.gameStarted) { UIManager.toast('请先开始游戏', 'warning'); return; }
    this._loadStreamMode();
    this._backup = JSON.parse(JSON.stringify({
      state: GameEngine.state,
      api: localStorage.getItem('if-api-config'),
    }));
    this._loadSettings();
    this._loadLayout();
    this._loadAPI();
    this._loadTokens();
    document.getElementById('settings-overlay').classList.remove('hidden');
    this.switchTab(0);
  },

  close() { document.getElementById('settings-overlay').classList.add('hidden'); },

  switchTab(idx) {
    for (let i = 0; i < 3; i++) {
      document.getElementById('settings-tab-' + i).classList.toggle('active', i === idx);
      document.getElementById('settings-page-' + i).classList.toggle('active', i === idx);
    }
    if (idx === 1) this.previewLayout();
  },

  _loadSettings() {
    const g = GameEngine.state;
    document.getElementById('set-genre').value = g.genre || '';
    document.getElementById('set-world').value = g.world || '';
    document.getElementById('set-era').value = g.era || '';
    document.getElementById('set-locations').value = g.locations || '';
    document.getElementById('set-factions').value = g.factions || '';
    document.getElementById('set-powersystem').value = g.powerSystem || '';
    document.getElementById('set-name').value = g.player.name || '';
    document.getElementById('set-age').value = g.player.age || 20;
    document.getElementById('set-sex').value = g.player.sex || '男';
    document.getElementById('set-personality').value = g.player.personality || '';
    document.getElementById('set-appearance').value = g.player.appearance || '';
    document.getElementById('set-background').value = g.player.background || '';
    document.getElementById('set-ability').value = g.player.ability || '';
    document.getElementById('set-goal').value = g.player.goal || '';
    document.getElementById('set-newchars').value = '';
  },

  _saveSettings() {
    const g = GameEngine.state;
    g.genre = document.getElementById('set-genre').value.trim();
    g.world = document.getElementById('set-world').value.trim();
    g.era = document.getElementById('set-era').value.trim();
    g.locations = document.getElementById('set-locations').value.trim();
    g.factions = document.getElementById('set-factions').value.trim();
    g.powerSystem = document.getElementById('set-powersystem').value.trim();
    const p = g.player;
    p.name = document.getElementById('set-name').value.trim() || p.name;
    p.age = parseInt(document.getElementById('set-age').value) || p.age;
    p.sex = document.getElementById('set-sex').value;
    p.personality = document.getElementById('set-personality').value.trim();
    p.appearance = document.getElementById('set-appearance').value.trim();
    p.background = document.getElementById('set-background').value.trim();
    p.ability = document.getElementById('set-ability').value.trim();
    p.goal = document.getElementById('set-goal').value.trim();
    const charsRaw = document.getElementById('set-newchars').value.trim();
    if (charsRaw) {
      charsRaw.split('\n').forEach(line => {
        const m = line.match(/^(.+?)\((.+?),(.+?),(.+)\)$/);
        if (m) {
          if (!p.relations) p.relations = {};
          GameEngine._relAdd(m[1].trim(), parseInt(m[3]));
        }
      });
    }
    UIManager.updateAllStatus();
  },

  _restoreFonts() {
    const fc = localStorage.getItem('if-font-choice') || '13';
    const fs = localStorage.getItem('if-font-status') || '12';
    this._applyFonts(fc, fs);
  },

  _applyFonts(fontChoice, fontStatus) {
    const root = document.documentElement.style;
    root.setProperty('--font-choice', fontChoice + 'px');
    root.setProperty('--font-status', fontStatus + 'px');
    // Apply to choice buttons
    document.querySelectorAll('.choice-btn').forEach(el => el.style.fontSize = fontChoice + 'px');
    // Apply to status panel sections  
    document.querySelectorAll('.stat-section .stat-row, .stat-section .item-row, .stat-section .relation-row').forEach(el => el.style.fontSize = fontStatus + 'px');
  },

  _loadLayout() {
    const el = document.getElementById('story-content');
    const cs = getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight) / parseFloat(cs.fontSize);
    const pd = parseInt(cs.paddingLeft) || 20;
    const fs = parseFloat(cs.fontSize) || 15;
    document.getElementById('set-line-height').value = Math.round(lh * 10) / 10;
    document.getElementById('set-padding').value = pd;
    document.getElementById('set-font-size').value = fs;
    document.getElementById('set-font-choice').value = localStorage.getItem('if-font-choice') || 13;
    document.getElementById('set-font-status').value = localStorage.getItem('if-font-status') || 12;
    this._loadOpacity();
    this.previewLayout();
  },

  previewLayout() {
    const p = document.getElementById('layout-preview');
    p.style.lineHeight = document.getElementById('set-line-height').value;
    p.style.padding = document.getElementById('set-padding').value + 'px';
    p.style.fontSize = document.getElementById('set-font-size').value + 'px';
    this._applyFonts(
      document.getElementById('set-font-choice').value,
      document.getElementById('set-font-status').value
    );
  },

  _saveLayout() {
    const el = document.getElementById('story-content');
    const lh = document.getElementById('set-line-height').value;
    const pd = document.getElementById('set-padding').value;
    const fs = document.getElementById('set-font-size').value;
    const fc = document.getElementById('set-font-choice').value;
    const fl = document.getElementById('set-font-status').value;
    el.style.lineHeight = lh;
    el.style.padding = pd + 'px 24px';
    el.style.fontSize = fs + 'px';
    localStorage.setItem('if-line-height', lh);
    localStorage.setItem('if-padding', pd);
    localStorage.setItem('if-font-size', fs);
    localStorage.setItem('if-font-choice', fc);
    localStorage.setItem('if-font-status', fl);
    this._applyFonts(fc, fl);
  },

  selectTheme(name, silent) {
    this._theme = name;
    document.querySelectorAll('.theme-dot').forEach(d => d.classList.toggle('selected', d.dataset.theme === name));
    const themes = {
      gold: {
        bg: '#0a0a14', panel: '#12122a', card: '#1a1a35', border: '#2a2a4a',
        gold: '#c9a050', goldLight: '#e8c97a', text: '#d0c8b8', textDim: '#8888a0',
        textBright: '#f0ead6', accent: '#5b8def', accentGlow: 'rgba(91,141,239,0.3)',
      },
      blue: {
        bg: '#0a141e', panel: '#101e2e', card: '#162636', border: '#263850',
        gold: '#3b82f6', goldLight: '#93c5fd', text: '#c0d0e0', textDim: '#6a8aaa',
        textBright: '#e0f0ff', accent: '#f59e0b', accentGlow: 'rgba(245,158,11,0.3)',
      },
      green: {
        bg: '#0a140d', panel: '#0f1f14', card: '#15291b', border: '#253f2e',
        gold: '#22c55e', goldLight: '#86efac', text: '#c0d8c4', textDim: '#6a9878',
        textBright: '#e0ffe4', accent: '#a855f7', accentGlow: 'rgba(168,85,247,0.3)',
      },
      purple: {
        bg: '#100a1a', panel: '#1a1228', card: '#241a36', border: '#3a2850',
        gold: '#a855f7', goldLight: '#d8b4fe', text: '#d0c0e0', textDim: '#8868aa',
        textBright: '#f0e0ff', accent: '#22c55e', accentGlow: 'rgba(34,197,94,0.3)',
      },
    };
    const t = themes[name] || themes.gold;
    const root = document.documentElement.style;
    root.setProperty('--bg', t.bg);
    root.setProperty('--panel', t.panel);
    root.setProperty('--card', t.card);
    root.setProperty('--border', t.border);
    root.setProperty('--gold', t.gold);
    root.setProperty('--gold-light', t.goldLight);
    root.setProperty('--text', t.text);
    root.setProperty('--text-dim', t.textDim);
    root.setProperty('--text-bright', t.textBright);
    root.setProperty('--accent', t.accent);
    root.setProperty('--accent-glow', t.accentGlow);
    localStorage.setItem('if-theme', name);
    if (!silent) UIManager.toast('主题已切换', 'success');
  },

  _loadAPI() {
    const cfg = localStorage.getItem('if-api-config');
    if (cfg) {
      try {
        const c = JSON.parse(cfg);
        document.getElementById('set-api-url').value = c.api_url || '';
        document.getElementById('set-api-key').value = c.api_key || '';
        document.getElementById('set-api-model').value = c.api_model || '';
      } catch(e) {}
    }
  },

  async saveAPIConfig() {
    const key = document.getElementById('set-api-key').value.trim();
    const url = document.getElementById('set-api-url').value.trim();
    const model = document.getElementById('set-api-model').value.trim();
    const err = document.getElementById('set-api-error');
    if (!key || !url) { err.textContent = '请填写完整'; err.style.display = ''; return; }
    err.style.display = ''; err.style.color = 'var(--ai-color)'; err.textContent = '正在验证...';
    try {
      const r = await fetch('/config', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: key, api_url: url, api_model: model }),
      });
      const d = await r.json();
      if (d.ok) {
        localStorage.setItem('if-api-config', JSON.stringify({ api_key: key, api_url: url, api_model: model, preset: 'custom' }));
        err.style.color = 'var(--success)'; err.textContent = '验证通过！';
        setTimeout(() => err.style.display = 'none', 2000);
      } else {
        err.style.color = 'var(--danger)'; err.textContent = d.error || '验证失败';
      }
    } catch(e) {
      err.style.color = 'var(--danger)'; err.textContent = '连接失败：' + e.message;
    }
  },

  toggleApiKey() {
    const el = document.getElementById('set-api-key');
    el.type = el.type === 'password' ? 'text' : 'password';
  },

  toggleStreamMode() {
    const el = document.getElementById('set-stream-mode');
    localStorage.setItem('if-stream-mode', el.checked ? 'true' : 'false');
  },

  _loadStreamMode() {
    const el = document.getElementById('set-stream-mode');
    if (el) el.checked = localStorage.getItem('if-stream-mode') === 'true';
  },

  async _loadTokens() {
    try {
      const r = await fetch('/token-usage');
      const d = await r.json();
      document.getElementById('tokens-prompt').textContent = (d.prompt_tokens || 0).toLocaleString();
      document.getElementById('tokens-completion').textContent = (d.completion_tokens || 0).toLocaleString();
      document.getElementById('tokens-total').textContent = (d.total_tokens || 0).toLocaleString();
    } catch(e) {}
  },

  // ── Panel opacity ──
  _restoreOpacity() {
    const story = localStorage.getItem('if-opacity-story');
    const status = localStorage.getItem('if-opacity-status');
    const choice = localStorage.getItem('if-opacity-choice');
    if (story !== null) this._applyOpacity('story', parseInt(story));
    if (status !== null) this._applyOpacity('status', parseInt(status));
    if (choice !== null) this._applyOpacity('choice', parseInt(choice));
  },

  _applyOpacity(target, val) {
    // val: 0-100 percentage
    const a = val / 100;
    if (target === 'story') {
      const el = document.getElementById('story-panel');
      el.style.background = `rgba(10,10,20,${a})`;
      el.style.backdropFilter = a === 0 ? 'none' : 'blur(8px)';
      el.style.webkitBackdropFilter = a === 0 ? 'none' : 'blur(8px)';
      // story-header follows story panel opacity
      const header = document.getElementById('story-header');
      if (header) {
        header.style.background = `rgba(18,18,42,${Math.min(a * 0.8, 0.6)})`;
        header.style.backdropFilter = a === 0 ? 'none' : 'blur(8px)';
        header.style.webkitBackdropFilter = a === 0 ? 'none' : 'blur(8px)';
      }
    } else if (target === 'status') {
      const el = document.getElementById('status-panel');
      el.style.background = `rgba(18,18,42,${a})`;
      el.style.backdropFilter = a === 0 ? 'none' : 'blur(12px)';
      el.style.webkitBackdropFilter = a === 0 ? 'none' : 'blur(12px)';
    } else if (target === 'choice') {
      const el = document.getElementById('choice-bar');
      el.style.background = `rgba(18,18,42,${a})`;
      el.style.backdropFilter = a === 0 ? 'none' : 'blur(12px)';
      el.style.webkitBackdropFilter = a === 0 ? 'none' : 'blur(12px)';
    }
  },

  previewOpacity() {
    const story = parseInt(document.getElementById('set-story-opacity').value);
    const status = parseInt(document.getElementById('set-status-opacity').value);
    const choice = parseInt(document.getElementById('set-choice-opacity').value);
    document.getElementById('val-story-opacity').textContent = story + '%';
    document.getElementById('val-status-opacity').textContent = status + '%';
    document.getElementById('val-choice-opacity').textContent = choice + '%';
    this._applyOpacity('story', story);
    this._applyOpacity('status', status);
    this._applyOpacity('choice', choice);
  },

  _loadOpacity() {
    const story = localStorage.getItem('if-opacity-story') || '75';
    const status = localStorage.getItem('if-opacity-status') || '88';
    const choice = localStorage.getItem('if-opacity-choice') || '88';
    document.getElementById('set-story-opacity').value = story;
    document.getElementById('set-status-opacity').value = status;
    document.getElementById('set-choice-opacity').value = choice;
    document.getElementById('val-story-opacity').textContent = story + '%';
    document.getElementById('val-status-opacity').textContent = status + '%';
    document.getElementById('val-choice-opacity').textContent = choice + '%';
  },

  _saveOpacity() {
    const story = document.getElementById('set-story-opacity').value;
    const status = document.getElementById('set-status-opacity').value;
    const choice = document.getElementById('set-choice-opacity').value;
    localStorage.setItem('if-opacity-story', story);
    localStorage.setItem('if-opacity-status', status);
    localStorage.setItem('if-opacity-choice', choice);
  },

  save() {
    this._saveSettings();
    this._saveLayout();
    this._saveOpacity();
    this.close();
    UIManager.toast('设置已保存', 'success');
  },

  cancel() {
    if (this._backup) {
      GameEngine.state = this._backup.state;
      UIManager.updateAllStatus();
    }
    // Restore opacity to saved values
    this._restoreOpacity();
    this.close();
  },
};

// ============================