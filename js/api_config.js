// ============================
// API CONFIGURATION
// ============================

import { UIManager } from './ui_manager.js';
import { ContentGenerator } from './content_generator.js';
import { SaveManager } from './save_manager.js';

export const APIConfig = {
  _preset: 'deepseek',
  init() {
    // Load saved config from localStorage
    const saved = localStorage.getItem('if-api-config');
    if (saved) {
      try {
        const cfg = JSON.parse(saved);
        document.getElementById('api-url').value = cfg.api_url || 'https://api.deepseek.com/v1/chat/completions';
        document.getElementById('api-key').value = cfg.api_key || '';
        document.getElementById('api-model').value = cfg.api_model || 'deepseek-chat';
        this._preset = cfg.preset || 'deepseek';
      } catch(e) { /* ignore bad data */ }
    }

    // Bind preset buttons
    document.querySelectorAll('#api-preset-grid .genre-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#api-preset-grid .genre-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._preset = btn.dataset.preset;
        if (this._preset === 'deepseek') {
          document.getElementById('api-url').value = 'https://api.deepseek.com/v1/chat/completions';
          document.getElementById('api-model').value = 'deepseek-chat';
        } else if (this._preset === 'openai') {
          document.getElementById('api-url').value = 'https://api.openai.com/v1/chat/completions';
          document.getElementById('api-model').value = 'gpt-4o';
        } else {
          document.getElementById('api-url').value = '';
          document.getElementById('api-model').value = '';
        }
      });
      // Mark preset button active
      if (btn.dataset.preset === this._preset) btn.classList.add('active');
    });

    // Auto-send config if saved
    if (saved) {
      try {
        const cfg = JSON.parse(saved);
        if (cfg.api_key) {
          this._testAPI(cfg.api_key, cfg.api_url, cfg.api_model, true);
        }
      } catch(e) {}
    }

    // Show "继续冒险" button if there's any save
    this._checkForSaves();
  },

  _checkForSaves() {
    let hasSave = false;
    for (let i = 0; i < 5; i++) {
      if (localStorage.getItem(`if-save-${i}`)) { hasSave = true; break; }
    }
    return hasSave;
  },

  _checkForSaveBanner() {
    document.getElementById('continue-banner').style.display = this._checkForSaves() ? '' : 'none';
  },

  findLatestSave() {
    let latest = null, latestSlot = -1;
    for (let i = 0; i < 5; i++) {
      const raw = localStorage.getItem(`if-save-${i}`);
      if (!raw) continue;
      try {
        const data = JSON.parse(raw);
        // Use the save timestamp; if missing, prefer lower slot numbers
        if (!latest || (data.time || '') > (latest.time || '')) {
          latest = data; latestSlot = i;
        }
      } catch(e) {}
    }
    return { data: latest, slot: latestSlot };
  },

  continueAdventure() {
    const { data, slot } = this.findLatestSave();
    if (!data) { UIManager.toast('没有找到存档', 'error'); return; }
    // Save current API config silently so server knows it
    const apiKey = document.getElementById('api-key').value.trim();
    const apiUrl = document.getElementById('api-url').value.trim();
    const apiModel = document.getElementById('api-model').value.trim();
    if (apiKey && apiUrl && apiModel) {
      localStorage.setItem('if-api-config', JSON.stringify({
        api_key: apiKey, api_url: apiUrl, api_model: apiModel, preset: this._preset
      }));
      this._testAPI(apiKey, apiUrl, apiModel, true);
    }
    document.getElementById('setup-overlay').classList.add('hidden');
    SaveManager.load(slot);
  },

  _toggleKey() {
    const el = document.getElementById('api-key');
    el.type = el.type === 'password' ? 'text' : 'password';
  },

  async save() {
    const apiKey = document.getElementById('api-key').value.trim();
    const apiUrl = document.getElementById('api-url').value.trim();
    const apiModel = document.getElementById('api-model').value.trim();
    const errDiv = document.getElementById('api-config-error');
    const saveBtn = document.querySelector('#api-config-card .btn.primary');

    if (!apiKey) {
      errDiv.textContent = '请输入 API Key';
      errDiv.style.display = ''; errDiv.style.color = 'var(--danger)'; return;
    }
    if (!apiUrl) {
      errDiv.textContent = '请输入 API 地址';
      errDiv.style.display = ''; errDiv.style.color = 'var(--danger)'; return;
    }

    errDiv.style.display = 'none';
    document.getElementById('api-key').disabled = true;
    saveBtn.disabled = true;
    errDiv.style.color = 'var(--ai-color)';
    errDiv.textContent = '正在验证 API 连接...';
    errDiv.style.display = '';

    // Send to server (server will test before saving)
    const result = await this._testAPI(apiKey, apiUrl, apiModel, false);
    document.getElementById('api-key').disabled = false;
    saveBtn.disabled = false;

    if (result === true) {
      // Save to localStorage only on success
      localStorage.setItem('if-api-config', JSON.stringify({
        api_key: apiKey, api_url: apiUrl, api_model: apiModel, preset: this._preset
      }));
      errDiv.style.color = 'var(--success)';
      errDiv.textContent = '验证通过！正在进入设定...';
      setTimeout(() => {
        document.getElementById('api-config-overlay').classList.add('hidden');
        document.getElementById('setup-overlay').classList.remove('hidden');
        APIConfig._checkForSaveBanner();
      }, 600);
    } else {
      errDiv.style.color = 'var(--danger)';
      errDiv.textContent = result || 'API 验证失败，请检查配置';
      errDiv.style.display = '';
    }
  },

  skip() {
    // Skip API config — save current inputs so user doesn't lose them, then go to setup
    const apiKey = document.getElementById('api-key').value.trim();
    const apiUrl = document.getElementById('api-url').value.trim();
    const apiModel = document.getElementById('api-model').value.trim();
    if (apiKey && apiUrl && apiModel) {
      localStorage.setItem('if-api-config', JSON.stringify({
        api_key: apiKey, api_url: apiUrl, api_model: apiModel, preset: this._preset
      }));
      // Try to validate in background but don't wait
      this._testAPI(apiKey, apiUrl, apiModel, true);
    }
    document.getElementById('api-config-overlay').classList.add('hidden');
    document.getElementById('setup-overlay').classList.remove('hidden');
    APIConfig._checkForSaveBanner();
  },

  async _testAPI(key, url, model, silent) {
    try {
      const resp = await fetch('/config?_=' + Date.now(), {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({api_key: key, api_url: url, api_model: model}),
        signal: AbortSignal.timeout(20000),
      });
      const data = await resp.json();
      if (data.ok) {
        ContentGenerator.serverReady = true;
        return true;
      }
      return data.error || '配置失败';
    } catch(e) {
      return '无法连接到本地服务器，请确认已通过启动.bat打开';
    }
  },

  _toggleKey() {
    const el = document.getElementById('api-key');
    el.type = el.type === 'password' ? 'text' : 'password';
  }
};

// ============================