// ============================
// SETUP WIZARD
// ============================

import { ContentGenerator } from './content_generator.js';
import { StoryMode } from './story_mode.js';
import { FilmImport } from './film_import.js';
import { GameEngine } from './game_engine.js';
import { UIManager } from './ui_manager.js';

export const SetupWizard = {
  currentTab: 0,
  aiTargetField: null,
  aiTargetLabel: '',

  switchTab(idx) {
    this.currentTab = idx;
    const setupCard = document.getElementById('setup-card');
    setupCard.querySelectorAll('.setup-tab').forEach((t,i) => t.classList.toggle('active', i===idx));
    setupCard.querySelectorAll('.setup-page').forEach((p,i) => p.classList.toggle('active', i===idx));
    document.getElementById('setup-prev').style.display = idx===0 ? 'none':'inline-block';
    document.getElementById('setup-next').style.display = idx===2 ? 'none':'inline-block';
    document.getElementById('setup-start').style.display = idx===2 ? 'inline-block':'none';
    document.getElementById('setup-step-indicator').textContent = `${idx+1} / 3`;
    if (idx===2) this.buildSummary();
  },

  nextTab() {
    if (this.currentTab === 0) {
      const genre = this._getFieldValue('w-genre');
      if (!genre) { UIManager.toast('请先选择冒险类型！', 'warning'); return; }
    }
    if (this.currentTab < 2) this.switchTab(this.currentTab+1);
  },
  prevTab() { if (this.currentTab > 0) this.switchTab(this.currentTab-1); },

  // ====== GENRE ======
  selectGenre(genre) {
    if (genre === 'custom') {
      document.getElementById('genre-custom-wrap').classList.remove('hidden');
      document.getElementById('w-genre-custom').focus();
      return;
    }
    document.getElementById('genre-custom-wrap').classList.add('hidden');
    document.getElementById('w-genre').value = genre;
    document.querySelectorAll('.genre-btn').forEach(b => b.classList.remove('selected'));
    const btn = document.querySelector(`.genre-btn[data-genre="${genre}"]`);
    if (btn) btn.classList.add('selected');
  },

  applyCustomGenre() {
    const val = document.getElementById('w-genre-custom').value.trim();
    if (!val) { UIManager.toast('请输入冒险类型', 'warning'); return; }
    document.getElementById('w-genre').value = val;
    document.querySelectorAll('.genre-btn').forEach(b => b.classList.remove('selected'));
    document.getElementById('genre-custom-btn').classList.add('selected');
    document.getElementById('genre-custom-wrap').classList.add('hidden');
    UIManager.toast(`冒险类型：${val}`, 'success');
  },

  addFaction() {
    const list = document.getElementById('faction-list');
    const div = document.createElement('div');
    div.className = 'faction-item';
    div.innerHTML = `<button class="faction-del" onclick="SetupWizard.removeFaction(this)" title="删除">x</button>
      <div class="faction-row">
        <input type="text" placeholder="势力名称" class="f-name">
        <input type="text" placeholder="立场（正/反/中立）" class="f-align" style="max-width:120px;">
      </div>
      <input type="text" placeholder="简介" class="f-desc" style="margin-top:6px;">`;
    list.appendChild(div);
  },

  removeFaction(btn) {
    const items = document.querySelectorAll('.faction-item');
    if (items.length <= 1) { UIManager.toast('至少保留一个势力', 'warning'); return; }
    btn.closest('.faction-item').remove();
  },

  _applyFactionsBulk(text) {
    // Strip markdown bold markers everywhere
    let cleaned = text.replace(/\*\*(.+?)\*\*/g, '$1');

    // Split by numbered entries (1. 2. 3. etc) or bulleted entries
    let entries = cleaned.split(/\n(?=[\d]+[\.\、\)\s]+|\s*[-*•]\s+|\s*[①②③④⑤⑥⑦⑧⑨⑩])/);

    // Filter out preamble text (lines before first numbered/bulleted entry)
    entries = entries.filter(e => {
      const t = e.trim();
      return /^[\d]+[\.\、\)\s]+|^[-*•]\s+|^[①②③④⑤⑥⑦⑧⑨⑩]/.test(t);
    });

    // If no entries found by pattern, try simple line-based parsing
    if (entries.length === 0) {
      entries = cleaned.split('\n').filter(l => l.trim().length > 5);
    }

    const list = document.getElementById('faction-list');
    list.innerHTML = '';

    entries.forEach(entry => {
      // Join multi-line entry into single line
      let line = entry.replace(/\n\s*/g, ' ').trim();

      // Remove bullet/number prefix
      line = line.replace(/^[\d]+[\.\、\)\s]+/, '').replace(/^[-*•]\s*/, '').replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, '');

      // Remove markdown header artifacts
      line = line.replace(/^#{1,4}\s+.*$/, '');

      let name = '', align = '', desc = '';

      // Pattern 1: 势力名（立场）：简介
      let match = line.match(/^(.+?)[（(](.+?)[）)]\s*[：:]\s*(.+)$/);
      if (match) { name = match[1].trim(); align = match[2].trim(); desc = match[3].trim(); }

      // Pattern 2: 势力名：简介
      if (!name) {
        match = line.match(/^(.+?)[：:]\s*(.+)$/);
        if (match) { name = match[1].trim(); desc = match[2].trim(); }
      }

      // Pattern 3: 势力名（立场）
      if (!name) {
        match = line.match(/^(.+?)[（(](.+?)[）)]\s*$/);
        if (match) { name = match[1].trim(); align = match[2].trim(); }
      }

      // Fallback
      if (!name && line.length > 3) { name = line.trim().substring(0, 30); }

      if (!name) return;

      const div = document.createElement('div');
      div.className = 'faction-item';
      div.innerHTML = `<button class="faction-del" onclick="SetupWizard.removeFaction(this)" title="删除">x</button>
        <div class="faction-row">
          <input type="text" placeholder="势力名称" class="f-name" value="${this._esc(name)}">
          <input type="text" placeholder="立场" class="f-align" value="${this._esc(align)}" style="max-width:120px;">
        </div>
        <input type="text" placeholder="简介" class="f-desc" value="${this._esc(desc)}" style="margin-top:6px;">`;
      list.appendChild(div);
    });

    if (list.children.length === 0) {
      SetupWizard.addFaction();
    }
  },

  _getFieldValue(id) {
    const el = document.getElementById(id);
    if (!el) return '';
    if (id==='w-factions'||id==='w-factions-bulk') {
      const items = document.querySelectorAll('.faction-item');
      return Array.from(items).map(item => {
        const n = item.querySelector('.f-name').value.trim();
        const a = item.querySelector('.f-align').value.trim();
        const d = item.querySelector('.f-desc').value.trim();
        return n ? `${n}（${a||'未知'}）：${d||'暂无'}` : null;
      }).filter(Boolean).join('\n');
    }
    return el.value.trim();
  },

  _getFieldLabel(id) {
    const map = {
      'w-genre':'冒险类型','w-desc':'世界观概述','w-era':'时代背景',
      'w-locations':'核心地点','w-factions':'势力设定','w-factions-bulk':'势力设定',
      'w-power-system':'能力等级体系',
      'c-name':'姓名','c-age':'年龄','c-sex':'性别','c-personality':'性格描述',
      'c-one-line':'一句话描述','c-appearance':'外貌描述','c-background':'背景故事',
      'c-ability':'能力详细设定','c-goal':'初始目标/动机'
    };
    return map[id] || id;
  },

  openAI(targetId, label, contextFields) {
    this.aiTargetField = targetId;
    this.aiTargetLabel = label;
    document.getElementById('ai-h-target').textContent = `目标字段：${label}`;
    this._buildPrompt(contextFields);
    document.getElementById('ai-h-response').value = '';
    document.getElementById('ai-helper').classList.remove('hidden');
  },

  _buildPrompt(contextFields) {
    const parts = [];
    const genre = this._getFieldValue('w-genre');
    if (genre && !contextFields.includes('w-genre')) {
      contextFields.unshift('w-genre');
    }
    contextFields.forEach(fid => {
      let val = this._getFieldValue(fid);
      if (val) {
        const lbl = this._getFieldLabel(fid);
        parts.push(`【${lbl}】\n${val}`);
      }
    });
    const sep = parts.length ? '\n---\n' : '';
    const genreHint = genre ? `\n注意：请严格遵循「${genre}」题材的风格和世界观逻辑。` : '';
    const emptyHint = parts.length <= 1 ? `\n（用户只提供了冒险类型，请随机生成一个精彩的「${genre}」题材设定，要有创意和画面感）` : '';
    const prompt = `请根据以下信息，生成 "${this.aiTargetLabel}" 的内容。要求：贴合世界观、逻辑自洽、有画面感。直接输出内容，不需要解释或前缀。${genreHint}${emptyHint}\n\n${parts.join('\n\n')}${sep}\n请生成：${this.aiTargetLabel}`;
    document.getElementById('ai-h-prompt').value = prompt;
  },

  regenerateAI() {
    const ctxFields = this._getContextFieldsForTarget(this.aiTargetField);
    const originalPrompt = document.getElementById('ai-h-prompt').value;
    const variedPrompt = originalPrompt + '\n（请生成一个与之前不同的版本，换个角度或风格）';
    document.getElementById('ai-h-prompt').value = variedPrompt;
    document.getElementById('ai-h-response').value = '';
  },

  _getContextFieldsForTarget(targetId) {
    const map = {
      'w-desc': ['w-genre'],
      'w-era': ['w-genre','w-desc'],
      'w-locations': ['w-genre','w-desc','w-era'],
      'w-factions': ['w-genre','w-desc','w-era','w-locations'],
      'w-factions-bulk': ['w-genre','w-desc','w-era','w-locations'],
      'w-power-system': ['w-genre','w-desc','w-era','w-factions'],
      'c-name': ['w-genre','w-desc','c-sex','c-personality'],
      'c-personality': ['w-genre','w-desc','c-name','c-age','c-sex','c-one-line'],
      'c-one-line': ['w-genre','w-desc','c-name','c-age','c-sex','c-personality'],
      'c-appearance': ['w-genre','w-desc','c-name','c-age','c-sex','c-personality','c-one-line'],
      'c-background': ['w-genre','w-desc','w-era','w-factions','c-name','c-age','c-sex','c-personality','c-one-line'],
      'c-ability': ['w-genre','w-desc','w-power-system','c-name','c-background','c-personality'],
      'c-goal': ['w-genre','w-desc','w-factions','c-name','c-background','c-personality'],
    };
    return map[targetId] || [];
  },

  copyPrompt() {
    const box = document.getElementById('ai-h-prompt');
    box.select(); document.execCommand('copy');
    UIManager.toast('提示词已复制！粘贴给WorkBuddy吧', 'success');
  },

  applyAI() {
    const resp = document.getElementById('ai-h-response').value.trim();
    if (!resp) { UIManager.toast('请先在下方粘贴AI的生成结果', 'warning'); return; }

    const fid = this.aiTargetField;
    if (fid==='w-factions'||fid==='w-factions-bulk') {
      const lines = resp.split('\n').filter(l=>l.trim());
      const list = document.getElementById('faction-list');
      list.innerHTML = '';
      lines.forEach(line => {
        const match = line.match(/^(.+?)[（(](.+?)[）)]\s*[：:]\s*(.+)$/);
        const div = document.createElement('div');
        div.className = 'faction-item';
        if (match) {
          div.innerHTML = `<button class="faction-del" onclick="SetupWizard.removeFaction(this)" title="删除">x</button>
            <div class="faction-row">
              <input type="text" placeholder="势力名称" class="f-name" value="${this._esc(match[1])}">
              <input type="text" placeholder="立场" class="f-align" value="${this._esc(match[2])}" style="max-width:120px;">
            </div>
            <input type="text" placeholder="简介" class="f-desc" value="${this._esc(match[3])}" style="margin-top:6px;">`;
        } else {
          div.innerHTML = `<button class="faction-del" onclick="SetupWizard.removeFaction(this)" title="删除">x</button>
            <div class="faction-row">
              <input type="text" placeholder="势力名称" class="f-name" value="${this._esc(line)}">
              <input type="text" placeholder="立场" class="f-align" style="max-width:120px;">
            </div>
            <input type="text" placeholder="简介" class="f-desc" style="margin-top:6px;">`;
        }
        list.appendChild(div);
      });
    } else {
      const el = document.getElementById(fid);
      if (el) el.value = resp;
    }
    this.closeAI();
    UIManager.toast(`${this.aiTargetLabel} 已填入！`, 'success');
  },

  closeAI() { document.getElementById('ai-helper').classList.add('hidden'); },
  _esc(s) { return s.replace(/"/g,'&quot;').replace(/</g,'&lt;'); },

  buildSummary() {
    const w = { genre: this._getFieldValue('w-genre'), desc: this._getFieldValue('w-desc'),
      era: this._getFieldValue('w-era'), locations: this._getFieldValue('w-locations'),
      factions: this._getFieldValue('w-factions-bulk'), power: this._getFieldValue('w-power-system') };
    const c = { name: this._getFieldValue('c-name'), age: this._getFieldValue('c-age'),
      sex: this._getFieldValue('c-sex'), personality: this._getFieldValue('c-personality'),
      oneLine: this._getFieldValue('c-one-line'), appearance: this._getFieldValue('c-appearance'),
      background: this._getFieldValue('c-background'), ability: this._getFieldValue('c-ability'),
      goal: this._getFieldValue('c-goal') };

    document.getElementById('summary-world').innerHTML = `<h4>世界观</h4>
      ${w.genre?`<div class="sum-row"><span class="sum-label">冒险类型</span><span class="sum-value" style="color:var(--gold);">${w.genre}</span></div>`:''}
      ${w.era?`<div class="sum-row"><span class="sum-label">时代</span><span class="sum-value">${w.era}</span></div>`:''}
      ${w.desc?`<div class="sum-row"><span class="sum-label">概述</span><span class="sum-value">${w.desc.substring(0,80)}${w.desc.length>80?'...':''}</span></div>`:''}
      ${w.factions?`<div class="sum-row"><span class="sum-label">势力</span><span class="sum-value">${w.factions.replace(/\n/g,', ').substring(0,80)}</span></div>`:''}
      ${w.power?`<div class="sum-row"><span class="sum-label">能力体系</span><span class="sum-value">${w.power.substring(0,80)}</span></div>`:''}`;

    document.getElementById('summary-char').innerHTML = `<h4>主角</h4>
      <div class="sum-row"><span class="sum-label">姓名</span><span class="sum-value">${c.name||'---'} · ${c.sex||'?'} · ${c.age||'?'}岁</span></div>
      ${c.oneLine?`<div class="sum-row"><span class="sum-label">定位</span><span class="sum-value">${c.oneLine.substring(0,80)}</span></div>`:''}
      ${c.personality?`<div class="sum-row"><span class="sum-label">性格</span><span class="sum-value">${c.personality.substring(0,80)}</span></div>`:''}
      ${c.goal?`<div class="sum-row"><span class="sum-label">目标</span><span class="sum-value">${c.goal.substring(0,80)}</span></div>`:''}`;

    document.getElementById('summary-attrs').innerHTML = '<h4>状态面板</h4><div class="sum-row"><span class="sum-label">说明</span><span class="sum-value" style="color:var(--text-dim);">进入游戏后由AI根据能力体系自动生成</span></div>';
  },

  _collectAllSettings() {
    const p = {};
    p.genre = this._getFieldValue('w-genre');
    p.world = this._getFieldValue('w-desc');
    p.era = this._getFieldValue('w-era');
    p.locations = this._getFieldValue('w-locations');
    p.factions = this._getFieldValue('w-factions-bulk');
    p.powerSystem = this._getFieldValue('w-power-system');
    p.name = this._getFieldValue('c-name');
    p.age = parseInt(this._getFieldValue('c-age')) || 20;
    p.sex = this._getFieldValue('c-sex') || '男';
    p.personality = this._getFieldValue('c-personality');
    p.oneLine = this._getFieldValue('c-one-line');
    p.appearance = this._getFieldValue('c-appearance');
    p.background = this._getFieldValue('c-background');
    p.ability = this._getFieldValue('c-ability');
    p.goal = this._getFieldValue('c-goal');
    p.narrativeStyle = this._narrativeStyle;
    p.storyMode = this._storyMode || 'free';
    p.plotNodes = this._plotNodes || [];
    return p;
  },

  selectMode(mode) {
    this._storyMode = mode;
    document.getElementById('mode-free').checked = (mode === 'free');
    document.getElementById('mode-guided').checked = (mode === 'guided');
  },

  triggerImport() {
    const cfg = localStorage.getItem('if-api-config');
    if (!cfg) { UIManager.toast('请先在API配置页面配置API后再使用导入功能', 'warning'); return; }
    document.getElementById('import-file-input').click();
  },

  async handleImport(input) {
    const file = input.files[0];
    if (!file) return;
    // Show loading
    this._showImportLoading();
    try {
      const text = await this._readFile(file);
      // Send to server for AI extraction
      const result = await this._callImportAPI(text);
      if (result.ok) {
        this._fillSettings(result.data);
        UIManager.toast('设定导入成功！请检查并调整', 'success');
      } else {
        UIManager.toast(result.error || 'AI解析失败', 'error');
      }
    } catch(e) {
      UIManager.toast('导入失败：' + e.message, 'error');
    }
    this._hideImportLoading();
    input.value = ''; // Clear so same file can be re-imported
  },

  _showImportLoading() {
    UIManager.showLoading('命运之书正在解读设定…', 'AI正在分析文档中的世界观与角色信息');
  },

  _hideImportLoading() {
    UIManager.hideLoading();
  },

  _readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('文件读取失败'));
      const ext = file.name.split('.').pop().toLowerCase();
      if (ext === 'md' || ext === 'txt') {
        reader.readAsText(file, 'UTF-8');
      } else {
        // Try as text anyway
        reader.readAsText(file, 'UTF-8');
      }
    });
  },

  async _callImportAPI(text) {
    try {
      const resp = await fetch('/import-settings?_=' + Date.now(), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ text: text.substring(0, 15000) }),
        signal: AbortSignal.timeout(120000),
      });
      return await resp.json();
    } catch(e) {
      return { ok: false, error: '服务器连接失败：' + e.message };
    }
  },

  _fillSettings(data) {
    // Genre - click the matching button or set custom
    if (data.genre) {
      const predefined = ['东方玄幻','仙侠修真','西方魔幻','科幻末世','都市异能','重生穿越','游戏异界','悬疑灵异','历史架空','武侠江湖','大千世界'];
      if (predefined.includes(data.genre)) {
        this.selectGenre(data.genre);
      } else {
        // Custom genre
        document.getElementById('w-genre').value = data.genre;
        document.getElementById('w-genre-custom').value = data.genre;
        document.querySelectorAll('.genre-btn').forEach(b => b.classList.remove('selected'));
        const customBtn = document.getElementById('genre-custom-btn');
        if (customBtn) customBtn.classList.add('selected');
        document.getElementById('genre-custom-wrap').classList.remove('hidden');
      }
    }
    // Worldview fields
    if (data.world) this._setField('w-desc', data.world);
    if (data.era) this._setField('w-era', data.era);
    if (data.locations) this._setField('w-locations', Array.isArray(data.locations) ? data.locations.join('\n') : data.locations);
    if (data.factions) this._setField('w-factions-bulk', Array.isArray(data.factions) ? data.factions.join('\n') : data.factions);
    if (data.powerSystem) this._setField('w-power-system', data.powerSystem);
    // Character fields
    if (data.name) this._setField('c-name', data.name);
    if (data.age) this._setField('c-age', String(data.age));
    if (data.sex) {
      const el = document.getElementById('c-sex');
      if (el) el.value = data.sex;
    }
    if (data.personality) this._setField('c-personality', data.personality);
    if (data.oneLine) this._setField('c-one-line', data.oneLine);
    if (data.appearance) this._setField('c-appearance', data.appearance);
    if (data.background) this._setField('c-background', data.background);
    if (data.ability) this._setField('c-ability', data.ability);
    if (data.goal) this._setField('c-goal', data.goal);
    // Store narrative style for opening generation
    SetupWizard._narrativeStyle = data.narrativeStyle || null;
    SetupWizard._plotNodes = data.plotNodes || [];
    // Show mode picker if we have imported data
    document.getElementById('story-mode-picker').style.display = '';
    document.getElementById('mode-free').checked = true;
    SetupWizard._storyMode = 'free';
  },

  async generateBeats() {
    const genre = document.getElementById('w-genre')?.value || '';
    const world = document.getElementById('w-world')?.value || '';
    const era = document.getElementById('w-era')?.value || '';
    if (!genre) { UIManager.toast('请先填写冒险类型', 'warning'); return; }

    const btn = document.getElementById('btn-generate-beats');
    if (btn) { btn.disabled = true; btn.textContent = '生成中...'; }
    try {
      const resp = await fetch('/generate-beats', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          genre, world, era,
          protagonist: document.getElementById('w-name')?.value || '主角',
          goal: document.getElementById('w-goal')?.value || '',
        }),
      });
      const data = await resp.json();
      if (data.ok && data.beats) {
        SetupWizard._plotNodes = data.beats;
        document.getElementById('story-mode-picker').style.display = '';
        document.getElementById('mode-guided').checked = true;
        SetupWizard._storyMode = 'guided';
        UIManager.toast(`已生成 ${data.beats.length} 个剧情节点`, 'success');
      } else {
        UIManager.toast(data.error || '生成失败，请重试', 'error');
      }
    } catch(e) {
      UIManager.toast('无法连接服务器', 'error');
    }
    if (btn) { btn.disabled = false; btn.textContent = '自动生成剧情节点'; }
  },

  async generateSetting() {
    const premise = document.getElementById('premise-input')?.value.trim();
    if (!premise || premise.length < 4) { UIManager.toast('请输入至少一句话的构思', 'warning'); return; }

    const btn = document.getElementById('btn-gen-setting');
    if (btn) { btn.disabled = true; btn.textContent = '生成中...'; }
    try {
      const resp = await fetch('/generate-setting', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({premise}),
      });
      const data = await resp.json();
      if (data.ok && data.setting) {
        const s = data.setting;
        SetupWizard._generatedSetting = s;
        // Fill world fields
        this._setField('w-genre-custom', s.genre || '');
        this._setField('w-desc', s.world_desc || '');
        this._setField('w-era', s.era || '');
        this._setField('w-locations', s.locations || '');
        this._setField('w-factions', s.factions || '');
        this._setField('w-power', s.power_system || '');
        // Fill character fields
        this._setField('w-name', s.protagonist_name || '');
        this._setField('w-age', s.protagonist_age || '');
        this._setField('w-sex', s.protagonist_sex || '男');
        this._setField('w-personality', s.protagonist_personality || '');
        this._setField('w-background', s.protagonist_background || '');
        this._setField('w-ability', s.protagonist_ability || '');
        this._setField('w-goal', s.protagonist_goal || '');
        UIManager.toast('设定已填充，请检查并修改', 'success');
      } else {
        UIManager.toast(data.error || '生成失败', 'error');
      }
    } catch(e) {
      UIManager.toast('无法连接服务器', 'error');
    }
    if (btn) { btn.disabled = false; btn.textContent = '✨ AI 生成'; }
  },

  async transformSetting() {
    const target = prompt('输入目标风格（如：修仙/科幻/武侠/赛博朋克/校园...）：');
    if (!target) return;

    const source = {
      genre: document.getElementById('w-genre-custom')?.value || '',
      world_desc: document.getElementById('w-desc')?.value || '',
      era: document.getElementById('w-era')?.value || '',
      locations: document.getElementById('w-locations')?.value || '',
      factions: document.getElementById('w-factions')?.value || '',
      power_system: document.getElementById('w-power')?.value || '',
    };
    if (!source.world_desc) { UIManager.toast('请先生成或填写设定', 'warning'); return; }

    const btn = document.getElementById('btn-transform');
    if (btn) { btn.disabled = true; btn.textContent = '转换中...'; }
    try {
      const resp = await fetch('/transform-setting', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({source, target_style: target}),
      });
      const data = await resp.json();
      if (data.ok && data.setting) {
        const s = data.setting;
        this._setField('w-genre-custom', s.genre || '');
        this._setField('w-desc', s.world_desc || '');
        this._setField('w-era', s.era || '');
        this._setField('w-locations', s.locations || '');
        this._setField('w-factions', s.factions || '');
        this._setField('w-power', s.power_system || '');
        if (s.innovation_points) {
          UIManager.toast(`已转换为「${target}」风格。创新点：${s.innovation_points.slice(0,2).join('；')}`, 'success');
        } else {
          UIManager.toast(`已转换为「${target}」风格`, 'success');
        }
      } else {
        UIManager.toast(data.error || '转换失败', 'error');
      }
    } catch(e) {
      UIManager.toast('无法连接服务器', 'error');
    }
    if (btn) { btn.disabled = false; btn.textContent = '🔄 置换风格'; }
  },

  _setField(id, value) {
    const el = document.getElementById(id);
    if (el) { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }
  },
};

// ============================