// ============================
// FILM IMPORT — extract settings from film/TV IP
// ============================

import { GameEngine } from './game_engine.js';
import { UIManager } from './ui_manager.js';
import { SetupWizard } from './setup_wizard.js';

export const FilmImport = {
  _data: null,

  _prompt() {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'film-prompt-overlay';
    overlay.style.display = 'flex';
    overlay.innerHTML = `<div class="modal" style="max-width:400px;">
      <h3>🎬 步前人之后，续平行之名 —— 输入名称，AI 提取设定</h3>
      <p style="font-size:13px;color:var(--text-dim);">输入影视作品名称，AI 将提取世界观、角色设定并填入表单。</p>
      <input id="film-name-input" type="text" placeholder="例：哈利·波特 / 甄嬛传 / 权力的游戏" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:14px;margin:8px 0;">
      <div style="font-size:11px;color:var(--text-dim);margin-bottom:8px;">⚠ 冷门作品 AI 可能不熟悉，会用推断填充。</div>
      <button class="btn primary" style="width:100%;" onclick="FilmImport._doImport()">提取设定</button>
      <button class="btn" style="width:100%;margin-top:4px;" onclick="document.getElementById('film-prompt-overlay').remove()">取消</button>
    </div>`;
    document.body.appendChild(overlay);
    setTimeout(() => {
      const inp = document.getElementById('film-name-input');
      if (inp) { inp.focus(); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') this._doImport(); }); }
    }, 100);
  },

  _doImport() {
    const inp = document.getElementById('film-name-input');
    const overlay = document.getElementById('film-prompt-overlay');
    const name = inp ? inp.value.trim() : '';
    if (!name) { UIManager.toast('请输入作品名称', 'error'); return; }
    if (overlay) overlay.remove();
    this.import(name);
  },

  _showImportLoading() {
    UIManager.showLoading('命运之书正在提取设定…', 'AI正在分析作品的世界观与角色信息');
  },

  _hideImportLoading() {
    UIManager.hideLoading();
  },

  async import(name, exactName) {
    if (!name || name.trim().length < 2) {
      UIManager.toast('请输入影视作品名称', 'error');
      return;
    }
    this._showImportLoading();
    try {
      const body = { name: name.trim() };
      if (exactName) body.exact_name = exactName;
      const resp = await fetch('/import-film', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120000),
      });
      const data = await resp.json();
      this._hideImportLoading();
      if (!data.ok) {
        UIManager.toast(data.error || '提取失败', 'error');
        return;
      }
      this._data = data.data;
      // Check for ambiguity: if multiple works match, show candidate selector
      if (data.data.ambiguous && data.data.candidates) {
        this._showCandidates(data.data.candidates, name);
        return;
      }
      // Step 1: show start-point picker
      this._showStartPoint();
    } catch(e) {
      this._hideImportLoading();
      UIManager.toast('网络错误：' + e.message, 'error');
    }
  },

  // ── Ambiguous IP: show candidate selector ──
  _showCandidates(candidates, query) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'film-candidates-overlay';
    overlay.style.display = 'flex';

    const confLabels = {
      high:   { icon: '🟢', label: '非常熟悉，设定精准', color: '#4caf50' },
      medium: { icon: '🟡', label: '大致了解，基本可用', color: '#d4a040' },
      low:    { icon: '🔴', label: '仅有印象，推测为主', color: '#ff4444' },
    };

    let cards = '';
    candidates.forEach((c, i) => {
      const cf = confLabels[c.confidence] || confLabels.medium;
      cards += `<div class="film-cand-option" data-idx="${i}" style="
        border:1px solid var(--border);border-radius:10px;padding:14px;margin:8px 0;
        cursor:pointer;background:var(--bg);transition:all 0.2s;
      ">
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <strong style="font-size:15px;">${c.name}</strong>
          <span style="font-size:11px;color:${cf.color};">${cf.icon} ${cf.label}</span>
        </div>
        <div style="font-size:12px;color:var(--text-dim);margin-top:6px;">${c.note || ''}</div>
      </div>`;
    });

    overlay.innerHTML = `<div class="modal" style="max-width:520px;max-height:75vh;overflow:auto;">
      <h3>🔍 「${query}」指向多个作品，请选择具体版本</h3>
      <p style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">
        按 AI 熟悉度排序（🟢 高 → 🔴 低）。选AI最熟悉的版本可获得更高的设定质量。
      </p>
      ${cards}
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);">
        <p style="font-size:12px;color:var(--text-dim);margin-bottom:6px;">找不到想要的？手动输入精确名称：</p>
        <div style="display:flex;gap:8px;">
          <input id="film-custom-name" type="text" placeholder="例：机动奥特曼 漫画版 / Fate/Zero" style="flex:1;padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:14px;">
          <button class="btn primary" style="white-space:nowrap;" onclick="FilmImport._customCandidate()">直接解析</button>
        </div>
      </div>
      <button class="btn" style="width:100%;margin-top:8px;" onclick="document.getElementById('film-candidates-overlay').remove()">取消</button>
    </div>`;
    document.body.appendChild(overlay);

    // Bind click + hover for candidate cards
    setTimeout(() => {
      document.querySelectorAll('.film-cand-option').forEach(el => {
        const idx = parseInt(el.dataset.idx);
        el.addEventListener('click', () => this._selectCandidate(candidates[idx]));
        el.addEventListener('mouseenter', () => { el.style.borderColor = 'var(--accent)'; el.style.background = 'var(--card)'; });
        el.addEventListener('mouseleave', () => { el.style.borderColor = 'var(--border)'; el.style.background = 'var(--bg)'; });
      });
      const inp = document.getElementById('film-custom-name');
      if (inp) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') this._customCandidate(); });
    }, 50);
  },

  _selectCandidate(candidate) {
    document.getElementById('film-candidates-overlay').remove();
    // Re-call import with exact_name to skip ambiguity check
    this.import(candidate.name, candidate.name);
  },

  _customCandidate() {
    const inp = document.getElementById('film-custom-name');
    const name = inp ? inp.value.trim() : '';
    if (!name) { UIManager.toast('请输入作品名称', 'warning'); return; }
    document.getElementById('film-candidates-overlay').remove();
    this.import(name, name);
  },

  _showStartPoint() {
    const d = this._data;
    const rel = d.reliability || 'medium';
    const relLabels = { high: '✅ AI熟悉这部作品，高可信度', medium: '⚠ 部分设定基于推断，中等可信度', low: '❌ AI不太了解，大量推测，低可信度' };
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'film-start-overlay';
    overlay.style.display = 'flex';
    overlay.innerHTML = `<div class="modal" style="max-width:440px;">
      <h3>⚡ 选择冒险起点</h3>
      <p style="font-size:11px;margin-bottom:4px;color:var(--text-dim);">${relLabels[rel] || relLabels.medium}</p>
      <p style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">角色状态、世界观、势力分布都会因起点不同而变化。</p>
      <button class="btn" style="width:100%;padding:14px;margin-bottom:8px;border:1px solid var(--accent);color:var(--accent);background:linear-gradient(135deg,#1a1a30,#252540);text-align:left;"
        onclick="FilmImport._setStartPoint('beginning')">
        <div style="font-size:14px;color:var(--accent);">📖 从头开始，重走传奇</div>
        <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">原作开篇时间点，跟随主线剧情节点推进。你的选择可能改变一切。</div>
      </button>
      <button class="btn" style="width:100%;padding:14px;margin-bottom:8px;border:1px solid var(--gold);color:var(--gold-light);background:linear-gradient(135deg,#1a1a30,#252540);text-align:left;"
        onclick="FilmImport._setStartPoint('ending')">
        <div style="font-size:14px;color:var(--gold-light);">🌅 结局之后，新的开始</div>
        <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">原作已落幕，在结局世界观下展开全新冒险。前方是未知的篇章。</div>
      </button>
      <button class="btn" style="width:100%;margin-top:4px;" onclick="document.getElementById('film-start-overlay').remove()">取消</button>
    </div>`;
    document.body.appendChild(overlay);
  },

  _setStartPoint(point) {
    window._filmStartPoint = point;
    document.getElementById('film-start-overlay').remove();

    const d = this._data;
    const v = d[point] || d.beginning || {};

    // Auto-select "同人番外" genre
    SetupWizard.selectGenre('同人番外');

    // Fill world settings from chosen version
    const set = (id, val) => { if (val) document.getElementById(id).value = val; };
    set('w-desc', v.world_desc);
    set('w-era', v.era);
    set('w-locations', v.locations);
    if (v.factions && SetupWizard._applyFactionsBulk) SetupWizard._applyFactionsBulk(v.factions);
    set('w-power-system', v.power_system);

    // Store plot nodes (only for beginning)
    window._filmPlotNodes = (point === 'beginning' && v.plot_nodes) ? v.plot_nodes : [];

    // Show character selection from chosen version
    const opts = v.protagonist_options || [];
    if (opts.length === 0) {
      UIManager.toast('该版本未提取到主角选项，请手动填写', 'warning');
      return;
    }

    const rel = d.reliability || 'medium';
    const relStyles = {
      high:   { color: '#4caf50', bg: '#0a2810', text: '✅ 高可信度 — AI非常熟悉这部作品' },
      medium: { color: '#d4a040', bg: '#2a2010', text: '⚠ 中等可信度 — 部分设定基于推断' },
      low:    { color: '#ff4444', bg: '#300808', text: '❌ 低可信度 — 设定大量推测，强烈建议手动校对' },
    };
    const r = relStyles[rel] || relStyles.medium;
    const label = point === 'beginning' ? '从头开始' : '结局之后';

    let html = `<div style="padding:8px 12px;margin-bottom:8px;border-radius:6px;background:${r.bg};color:${r.color};font-size:12px;">${r.text}</div>`;
    html += `<h4>${label} · 选择主角身份（${opts.length}个选项）</h4>`;
    opts.forEach((o, i) => {
      html += `<div class="film-char-option" data-idx="${i}" style="border:1px solid var(--border);border-radius:8px;padding:12px;margin:8px 0;cursor:pointer;background:var(--bg);">
        <strong>${o.name}</strong> <span style="color:var(--text-dim);font-size:12px;">—— ${o.age||'?'}岁 · ${o.sex||''} · ${o.one_line||''}</span>
        <div style="font-size:12px;margin-top:4px;color:var(--text-dim);">性格：${o.personality||''}</div>
        <div style="font-size:12px;color:var(--text-dim);">背景：${o.background||''}</div>
        <div style="font-size:12px;color:var(--text-dim);">能力：${o.ability||''}</div>
        <div style="font-size:12px;color:var(--text-dim);">目标：${o.goal||''}</div>
      </div>`;
    });
    if (d.note) html += `<div style="font-size:11px;color:var(--accent);margin-top:8px;">⚠ ${d.note}</div>`;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'film-char-overlay';
    overlay.style.display = 'flex';
    overlay.innerHTML = `<div class="modal" style="max-width:520px;max-height:80vh;overflow:auto;">${html}
      <div style="margin-top:12px;text-align:center;">
        <button class="btn" onclick="FilmImport._skip()">跳过，手动编辑</button>
        <button class="btn" style="margin-left:4px;" onclick="FilmImport._close()">取消</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);

    // Click/hover handlers
    setTimeout(() => {
      document.querySelectorAll('.film-char-option').forEach(el => {
        el.addEventListener('click', () => {
          this._applyCharacter(opts[parseInt(el.dataset.idx)]);
        });
        el.addEventListener('mouseenter', () => { el.style.borderColor = 'var(--gold)'; el.style.background = 'var(--card)'; });
        el.addEventListener('mouseleave', () => { el.style.borderColor = 'var(--border)'; el.style.background = 'var(--bg)'; });
      });
    }, 50);
  },

  _applyCharacter(char) {
    const set = (id, val) => { if (val) document.getElementById(id).value = val; };
    set('c-name', char.name);
    if (char.age) document.getElementById('c-age').value = char.age;
    if (char.sex) document.getElementById('c-sex').value = char.sex;
    if (char.appearance) document.getElementById('c-appearance').value = char.appearance;
    set('c-personality', char.personality);
    set('c-background', char.background);
    set('c-ability', char.ability);
    set('c-goal', char.goal);
    set('c-one-line', char.one_line);
    this._close();
    UIManager.toast(`已选择主角：${char.name}`, 'success');
  },

  _skip() {
    this._close();
    UIManager.toast('已填入世界观设定，角色请手动编辑', 'info');
  },

  _close() {
    const overlay = document.getElementById('film-char-overlay');
    if (overlay) overlay.remove();
  },
};
