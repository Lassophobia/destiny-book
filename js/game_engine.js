// ============================
// GAME ENGINE
// ============================

import { SetupWizard } from './setup_wizard.js';
import { UIManager } from './ui_manager.js';
import { SettingsPanel } from './settings_panel.js';
import { SaveManager } from './save_manager.js';
import { ContentGenerator } from './content_generator.js';
import { stateEvents } from './state.js';
import { saoExplosion } from './sao_explosion.js';
import { StateManager } from './state_manager_sm.js';

window.StateManager = StateManager;

export const GameEngine = {
  state: {
    genre: '',
    worldName: '', world: '', era: '', locations: '', factions: '', powerSystem: '',
    narrativeStyle: null,
    storyMode: 'free', plotNodes: [],
    player: {
      name: '', background: '',
      age: 20, sex: '男', personality: '', oneLine: '', appearance: '', ability: '', goal: '',
      health: '健康', mood: '平淡',
      stats: {},          // Dynamic stats from AI layout (eg. 灵力, 异能等级, etc.)
      statsLayout: null,   // AI-generated layout for status panel
      skills: [], items: [], relations: {}, relationsMeta: {}, quests: [], foreshadows: [],
      history: []
    },
    chapter: 1, scene: 1, storyLog: [],
    currentChoices: [], choiceCount: 0,
    gameStarted: false, waitingForChoice: false,
    lastSnapshot: null, lastStoryHTML: '', lastSceneNum: 1,
  },

  // ── Relation Helpers ──────────────────────────────────
  _relVal(name) { return this.state.player.relations[name] || 0; },
  _relAdd(name, delta) {
    // Deduplicate: if a similar name exists, merge into it
    name = this._dedupeName(name);
    // CRITICAL: delta from AI may be a string like "2（初步信任）" — extract numeric part only
    const numDelta = typeof delta === 'string'
      ? (parseFloat(delta) || 0)
      : (typeof delta === 'number' ? delta : 0);
    const val = Math.max(-100, Math.min(100, Math.round(this._relVal(name) + numDelta)));
    this.state.player.relations[name] = val;
    const meta = this.state.player.relationsMeta[name] || {};
    meta.lastSeen = this.state.chapter;
    meta.intimacy = val;
    this.state.player.relationsMeta[name] = meta;
  },
  _relSetMeta(name, data) {
    const meta = this.state.player.relationsMeta[name] || {};
    Object.assign(meta, data);
    meta.lastSeen = this.state.chapter;
    this.state.player.relationsMeta[name] = meta;
  },

  // 根据亲密度值推断关系类型
  _inferRelationType(value) {
    if (value > 80) return '挚友';
    else if (value > 50) return '朋友';
    else if (value > 20) return '认识';
    else if (value > -20) return '路人';
    else if (value > -50) return '疏远';
    else if (value > -80) return '敌对';
    else return '死敌';
  },

  // Clean up AI-generated status/mood strings: "困惑+3" → "困惑", "-3级信任" → "不信任"
  _cleanStatusText(raw) {
    if (!raw || typeof raw !== 'string') return raw || '';
    return raw.trim().replace(/[+-]?\d+(\.\d+)?[%级层阶]?[\)）]?\s*$/, '').replace(/^\s*[+-]\d+\s*/, '').trim() || raw;
  },

  // Validate and clean AI-generated item names (filter garbage)
  // Returns cleaned name or null if the item should be discarded entirely
  _validateItemName(name, desc) {
    if (!name || typeof name !== 'string') return null;
    const trimmed = name.trim();
    if (trimmed.length < 2) return null;
    if (trimmed.length > 14) {
      // Name too long — likely a description used as name
      // If we have a shorter desc that looks like a real name, swap them
      if (desc && typeof desc === 'string' && desc.trim().length >= 2 && desc.trim().length <= 12) {
        return desc.trim();
      }
      return null;  // discard overlong "names"
    }
    // Patterns that indicate garbage/non-item text
    const junkPatterns = [
      /^(还在|的是|有了|而已|的话|那个|这个|没有|就是|还是|或者|虽然|但是|什么|怎么|不是|可以|应该|可能|一下|多了|少了|过了|已经|后来|然后|之后|以后|之前|之后|下次|上次|这次|每次)$/,  // common short phrases used as garbage
      /^[还在的是有了]$/,            // single nonsense chars — kept as broader catch
      /^(回复|确认|获得|领取|使用|装备|丢弃|已|未|去|在|把|被|让|给|跟|和|与|对|从|向|到|像|比|使)/,  // verb/preposition-starting action texts
      /(邮件|短信|通知).{0,4}(回复|确认|阅读|查看)/,  // action instructions
      /^.{0,3}(后|内|前|中|时)(日|天|小时|分钟|秒)(内|后|前)/,  // time-based actions
      /，.{10,}/,                   // contains comma + long continuation (description)
      /^《.+》$/,                    // book/document titles in 《》(keep these actually)
    ];
    for (const pat of junkPatterns) {
      if (pat.test(trimmed)) return null;
    }
    // Hard-coded junk set
    const junkSet = new Set(['无','没有','暂无','无新','未获得','初始装备','初始物品','未知','东西','物品']);
    if (junkSet.has(trimmed)) return null;
    return trimmed;
  },

  // Deduplicate names: if new name contains existing name or vice versa, use the longer one
  _dedupeName(name) {
    const existing = Object.keys(this.state.player.relations);
    for (const ex of existing) {
      if (ex === name) return name;  // exact match
      // "海格" ⊆ "鲁波·海格" → use "鲁波·海格"
      if (name.includes(ex) && name.length > ex.length) {
        // Migrate: copy intimacy from short name to long name, delete short name
        if (this.state.player.relations[name] === undefined) {
          this.state.player.relations[name] = this.state.player.relations[ex] || 0;
          this.state.player.relationsMeta[name] = this.state.player.relationsMeta[ex] || {};
        }
        delete this.state.player.relations[ex];
        delete this.state.player.relationsMeta[ex];
        return name;
      }
      // "鲁波·海格" contains "海格" → use longer name (already correct)
      if (ex.includes(name) && ex.length > name.length) {
        return ex;
      }
    }
    return name;
  },

  startGame() {
    const s = SetupWizard._collectAllSettings();
    if (!s.world || !s.name) { UIManager.toast('请至少填写世界观概述和主角姓名', 'warning'); return; }

    const gs = this.state;
    gs.genre = s.genre; gs.world = s.world; gs.era = s.era;
    gs.locations = s.locations; gs.factions = s.factions; gs.powerSystem = s.powerSystem;
    gs.narrativeStyle = s.narrativeStyle || null;
    gs.storyMode = s.storyMode || 'free';
    gs.plotNodes = s.plotNodes || [];

    const p = gs.player;
    p.name = s.name; p.age = s.age; p.sex = s.sex;
    p.personality = s.personality; p.oneLine = s.oneLine;
    p.appearance = s.appearance; p.background = s.background;
    p.ability = s.ability; p.goal = s.goal;
    p.health = '健康'; p.mood = '平淡';
    p.stats = {}; p.statsLayout = null;
    p.skills = [];
    p.items = [];
    p.relations = {};
    p.relationsMeta = {};
    p.quests = [{ title: '命运的起点', desc: '冒险刚刚开始', status: 'active' }];
    p.history = [];
    gs.chapter = 1; gs.scene = 1; gs.storyLog = []; gs.choiceCount = 0;
    gs.gameStarted = true; gs.waitingForChoice = false;

    // ── Initialize StateManager for memory + item tracking (Phase 4: async IndexedDB) ──
    StateManager.init(gs).catch(err => console.warn('[GameEngine] StateManager async init error:', err));

    // ── SAO meteor animation for game entry ──
    const setupOverlay = document.getElementById('setup-overlay');
    // Fade out setup overlay
    if (setupOverlay) {
      setupOverlay.style.transition = 'opacity 0.2s';
      setupOverlay.style.opacity = '0';
    }

    // Reveal main game UI (hidden during welcome + API config + setup)
    // Start at scale(0) — saoExplosion will animate to scale(1)
    const mainEl = document.getElementById('main');
    const topbarEl = document.getElementById('topbar');
    if (mainEl) { mainEl.classList.remove('app-hidden'); mainEl.style.transform = 'scale(0)'; mainEl.style.transformOrigin = 'center center'; }
    if (topbarEl) { topbarEl.classList.remove('app-hidden'); topbarEl.style.transform = 'scale(0)'; topbarEl.style.transformOrigin = 'center center'; }

    document.getElementById('story-content').innerHTML = '';
    document.getElementById('choice-bar').style.display = 'none';
    document.getElementById('story-header').style.display = 'flex';
    document.getElementById('topbar-subtitle').textContent = '· 准备启程';
    // Glossary toggle initial state
    const gb = document.getElementById('glossary-toggle');
    if (gb) { gb.style.color = this._glossaryOn ? 'var(--accent)' : 'var(--text-dim)'; gb.style.borderColor = this._glossaryOn ? 'var(--accent)' : 'var(--border)'; }
    try { UIManager.updateAllStatus(); } catch(e) { UIManager.toast('状态栏错误: '+e.message, 'error'); }
    stateEvents.emit('changed', this.state);

    // Launch meteor animation after setup fades out
    setTimeout(() => {
      if (setupOverlay) setupOverlay.classList.add('hidden');

      // Animate #main and #topbar from center
      // Use a wrapper approach: animate a common parent container
      saoExplosion({
        onComplete: () => {
          // Clean up inline styles
          if (mainEl) { mainEl.style.transform = ''; mainEl.style.transformOrigin = ''; }
          if (topbarEl) { topbarEl.style.transform = ''; topbarEl.style.transformOrigin = ''; }
        },
      });

      // Manually animate #main and #topbar scale in sync with saoExplosion
      const startTime = performance.now();
      const maxDiag = Math.sqrt(window.innerWidth * window.innerWidth + window.innerHeight * window.innerHeight) / 2 + 100;
      const totalDuration = Math.min(5, Math.max(2.5, maxDiag / 200 + 0.5));
      function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

      function scaleAnimate(now) {
        const elapsed = (now - startTime) / 1000;
        const progress = Math.min(1, elapsed / totalDuration);
        const scale = easeOutCubic(progress);
        if (mainEl) mainEl.style.transform = `scale(${scale})`;
        if (topbarEl) topbarEl.style.transform = `scale(${scale})`;
        if (progress < 1) requestAnimationFrame(scaleAnimate);
      }
      requestAnimationFrame(scaleAnimate);
    }, 200);

    UIManager.toast('命运之轮开始转动…', 'success');
    this._fetchPlayerLayout();
    this._generateOpeningScene();
  },

  async _fetchPlayerLayout() {
    const gs = this.state; const p = gs.player;
    try {
      const resp = await fetch('/player-layout', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          genre: gs.genre, power_system: gs.powerSystem, ability: p.ability,
          name: p.name, personality: p.personality,
        }),
        signal: AbortSignal.timeout(60000),
      });
      const data = await resp.json();
      if (data.ok && data.layout) {
        p.statsLayout = data.layout;
        // Initialize dynamic stats
        if (data.layout.stats) {
          data.layout.stats.forEach(s => { p.stats[s.id] = s.value; });
        }
        UIManager.updateAllStatus();
      }
    } catch(e) { console.warn('Layout fetch failed:', e.message); }
  },

  _saveSnapshot() {
    const gs = this.state;
    gs.lastSnapshot = JSON.parse(JSON.stringify(gs.player));
    gs.lastStoryHTML = document.getElementById('story-content').innerHTML;
    gs.lastChoicesHTML = document.getElementById('choices-container').innerHTML;
    gs.lastChoices = [...gs.currentChoices];  // needed to re-bind click handlers
    gs.lastSceneNum = gs.scene;
    document.getElementById('undo-btn').style.display = 'none';
  },

  undo() {
    const gs = this.state;
    if (!gs.lastSnapshot) { UIManager.toast('没有可反悔的操作', 'warning'); return; }

    // Restore player state
    const snap = gs.lastSnapshot;
    Object.assign(gs.player, snap);

    // Restore scene number (don't increment)
    gs.scene = gs.lastSceneNum;

    // Restore story DOM
    document.getElementById('story-content').innerHTML = gs.lastStoryHTML;

    // Remove the last history entry (the choice that was undone)
    if (gs.player.history.length > 0) {
      gs.player.history.pop();
    }

    // Roll back story log to before the AI content was added
    // The last entry in storyLog is the AI-generated content
    if (gs.storyLog.length > 0) {
      gs.storyLog.pop();
    }

    // Clear snapshot (can't undo twice)
    const savedChoices = gs.lastChoices || [];
    const savedChoicesHTML = gs.lastChoicesHTML || '';
    gs.lastSnapshot = null;
    gs.lastStoryHTML = '';
    gs.lastChoices = [];
    gs.lastChoicesHTML = '';

    // Hide undo button
    document.getElementById('undo-btn').style.display = 'none';

    // Show the previous choices again — restore HTML then re-bind handlers
    document.getElementById('choices-container').innerHTML = savedChoicesHTML;
    document.getElementById('choice-bar').style.display = 'block';
    gs.waitingForChoice = true;
    // Re-bind click handlers (lost during innerHTML restore)
    if (savedChoices.length > 0) {
      const btns = document.querySelectorAll('#choices-container .choice-btn');
      btns.forEach((btn, i) => {
        if (!btn.classList.contains('disabled-choice') && i < savedChoices.length) {
          btn.onclick = () => this._handleChoice(i);
        }
      });
      // Re-bind dice buttons
      document.querySelectorAll('#choices-container button[onclick*="GameEngine._handleDice"]').forEach(btn => {
        const match = btn.getAttribute('onclick')?.match(/GameEngine\._handleDice\((\d+),\s*(\d+)\)/);
        if (match) btn.onclick = () => GameEngine._handleDice(+match[1], +match[2]);
      });
    }

    // Update UI
    document.getElementById('chapter-label').textContent = `第${gs.chapter}章`;
    document.getElementById('scene-label').textContent = `第${gs.scene}节`;
    document.getElementById('story-content').scrollTop = document.getElementById('story-content').scrollHeight;
    UIManager.updateAllStatus();
    UIManager.toast('已反悔，可重新选择', 'warning');
  },

  resetGame() {
    if (this.state.gameStarted && !confirm('确定要开始新游戏吗？当前进度将丢失。')) return;
    this.state.gameStarted = false; this.state.waitingForChoice = false;
    // Re-hide main game UI, show setup overlay
    const mainEl = document.getElementById('main');
    const topbarEl = document.getElementById('topbar');
    const setupOverlay = document.getElementById('setup-overlay');
    if (mainEl) { mainEl.classList.add('app-hidden'); mainEl.style.transform = ''; mainEl.style.transformOrigin = ''; }
    if (topbarEl) { topbarEl.classList.add('app-hidden'); topbarEl.style.transform = ''; topbarEl.style.transformOrigin = ''; }
    if (setupOverlay) { setupOverlay.classList.remove('hidden'); setupOverlay.style.transition = ''; setupOverlay.style.opacity = ''; }
    APIConfig._checkForSaveBanner();
    document.getElementById('story-content').innerHTML = '';
    document.getElementById('choice-bar').style.display = 'none';
    document.getElementById('topbar-subtitle').textContent = '· 准备启程';
    SetupWizard.switchTab(0);
  },

  _generateOpeningScene() {
    document.getElementById('chapter-label').textContent = '序章';
    document.getElementById('scene-label').textContent = '命运的起点';
    this._fetchStory('故事开始，主角的冒险拉开序幕', true);
  },

  _generateChoicesForOpening() {
    this._fetchStory('', true);
  },

  _handleChoice(index) {
    if (!this.state.waitingForChoice) return;

    // Save snapshot for undo
    this._saveSnapshot();

    this.state.waitingForChoice = false;
    document.getElementById('choice-bar').style.display = 'none';
    const choice = this.state.currentChoices[index];
    const p = this.state.player;
    p.history.push({ chapter:this.state.chapter, scene:this.state.scene, choice:choice.text, timestamp:new Date().toISOString() });

    // ── Pre-check contradictions before applying effects ──
    if (choice.effects && StateManager.consistencyChecker) {
      const preCheck = StateManager.detectContradiction({
        type: 'apply_effects',
        effects: choice.effects,
      });
      if (preCheck.length > 0) {
        const errors = preCheck.filter(c => c.severity === 'error' || c.severity === 'critical');
        if (errors.length > 0) {
          console.warn('[ConsistencyCheck] 发现矛盾:', errors);
          // Still apply but log warnings - don't block gameplay
          const storyDiv = document.getElementById('story-content');
          const warnDiv = document.createElement('div');
          warnDiv.innerHTML = `<p class="system" style="color:#ffa502;">⚠️ 状态检测: ${errors.map(e=>e.message).join('; ')}</p>`;
          warnDiv.className = 'fade-in';
          storyDiv.appendChild(warnDiv);
        }
      }
    }

    this._applyEffects(choice.effects);
    const storyDiv = document.getElementById('story-content');
    const resultDiv = document.createElement('div');
    resultDiv.innerHTML = `<p class="action fade-in">▸ ${choice.text}</p>`;
    storyDiv.appendChild(resultDiv);

    // ── Phase 5: Record turn to StateManager (STM + LTM + CausalChain + Search) ──
    // Fire-and-forget: must NEVER block _fetchStory even if StateManager internals fail
    const lastStoryContent = this.state.storyLog.length > 0
      ? (this.state.storyLog[this.state.storyLog.length - 1].content || '').slice(0, 500)
      : '';
    Promise.resolve().then(() => {
      return StateManager.recordTurn({
        turn: this.state.choiceCount,
        choiceText: choice.text,
        effects: choice.effects || null,
        storyFragment: lastStoryContent,
      });
    }).catch(err => {
      console.warn('[GameEngine] recordTurn error (non-blocking):', err);
    });
    // NOTE: recordTurn runs asynchronously above. We intentionally do NOT await it.
    // The state:recorded event it emits is handled by DestinyPanel with rAF+try-catch protection.

    // _fetchStory is async — must use .catch(), not try/catch without await
    this._fetchStory(choice.text).catch(e => {
      console.error('[GameEngine] _fetchStory threw:', e);
      const loadEl = document.getElementById('story-loading');
      if (loadEl) loadEl.remove();
      this.state.waitingForChoice = true;
      document.getElementById('choice-bar').style.display = '';
      this._showAPIError('故事生成异常：' + (e.message || '').substring(0, 80),
        () => { this._fetchStory(choice.text); });
    });
  },

  handleCustomChoice() {
    const input = document.getElementById('custom-input').value.trim();
    if (!input) { UIManager.toast('请输入你的选择', 'warning'); return; }
    if (!this.state.waitingForChoice) return;

    // Save snapshot for undo
    this._saveSnapshot();

    const gs = this.state;
    const p = gs.player;

    // Evaluate impact before executing
    this._evaluateAndExecute(input);
  },

  async _evaluateAndExecute(input) {
    const gs = this.state; const p = gs.player;
    const storyLast = gs.storyLog.map(l=>l.content||'').join('\n').slice(-800);

    // Evaluate the impact of this custom choice
    let impact = 'moderate'; let reason = '';
    try {
      const resp = await fetch('/evaluate-choice?_=' + Date.now(), {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          choice: input, genre: gs.genre, world_desc: gs.world,
          player_name: p.name, story_last: storyLast,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await resp.json();
      impact = data.impact || 'moderate';
      reason = data.reason || '';
    } catch(e) {
      // If evaluation fails, default to moderate (will show save reminder)
      impact = 'moderate';
    }

    if (impact === 'major' || impact === 'moderate') {
      // Show confirmation dialog for both major and moderate impact
      const reasonText = reason || (impact === 'major' ? '此选择将重大影响剧情走向，建议先存档。' : '此选择可能影响剧情走向。');
      const warningText = impact === 'major' ? '⚠ 重大抉择' : '⚡ 请注意';
      const confirmLabel = impact === 'major' ? '确认执行并自动存档' : '确认并自动存档';
      document.getElementById('confirm-impact-reason').textContent = reasonText;
      document.getElementById('confirm-impact-title').textContent = warningText;
      document.getElementById('confirm-impact-text').textContent = `「${input}」`;
      document.getElementById('confirm-impact-yes').textContent = confirmLabel;
      document.getElementById('confirm-impact-overlay').classList.remove('hidden');

      const confirmed = await new Promise(resolve => {
        document.getElementById('confirm-impact-yes').onclick = () => { resolve(true); };
        document.getElementById('confirm-impact-cancel').onclick = () => { resolve(false); };
      });
      document.getElementById('confirm-impact-overlay').classList.add('hidden');
      if (!confirmed) {
        // User cancelled — restore state
        this.state.waitingForChoice = true;
        document.getElementById('choice-bar').style.display = '';
        return;
      }
      // Auto-save to slot 0 before proceeding
      SaveManager.quickSave();
    }

    // Proceed with custom choice
    this.state.waitingForChoice = false;
    document.getElementById('choice-bar').style.display = 'none';
    p.history.push({ chapter:gs.chapter, scene:gs.scene, choice:`[自定义] ${input}`, timestamp:new Date().toISOString() });
    UIManager.updateAllStatus();
    const storyDiv = document.getElementById('story-content');
    const div = document.createElement('div');
    div.innerHTML = `<p class="action fade-in">▸ [自定义] ${input}</p>`;
    storyDiv.appendChild(div);

    // ── Phase 5: Record turn to StateManager ──
    Promise.resolve().then(() => {
      return StateManager.recordTurn({
        turn: this.state.choiceCount,
        choiceText: '[自定义] ' + input,
        storyFragment: '',
      });
    }).catch(err => console.warn('[GameEngine] recordTurn (custom) error:', err));

    this._fetchStory(input).catch(e => {
      console.error('[GameEngine] _fetchStory (custom) threw:', e);
      const loadEl = document.getElementById('story-loading');
      if (loadEl) loadEl.remove();
      this.state.waitingForChoice = true;
      document.getElementById('choice-bar').style.display = '';
      this._showAPIError('故事生成异常：' + (e.message || '').substring(0, 80),
        () => { this._fetchStory(input); });
    });
  },

  async _fetchStory(choiceText, isOpening = false) {
    if (!ContentGenerator.serverReady) {
      this._showAPIError('AI服务未连接，请检查服务器是否运行',
        () => { this._fetchStory(choiceText, isOpening); });
      return;
    }
    const gs = this.state; const p = gs.player;
    const storyDiv = document.getElementById('story-content');
    const loadDiv = document.createElement('div');
    loadDiv.id = 'story-loading';
    const msgs = [
      '命运之书正在翻动...',
      '世界线正在编织新的篇章...',
      '命运的丝线正在交错...',
      '故事的河流涌动不息...',
      '星辰在纸页间流转...',
      '时光之沙缓缓坠落...',
      '命运的齿轮悄然转动...',
      '一缕墨香晕开了新的章节...',
      '远方传来了不可知的风...',
      '万物的脉络正在重新排列...',
      '古老的笔尖轻轻划过虚空...',
      '因果之线在你指尖缠绕...',
    ];
    const msg = msgs[Math.floor(Math.random() * msgs.length)];
    loadDiv.innerHTML = `<p class="system ai-loading" style="text-align:center;padding:16px;letter-spacing:2px;">${msg}</p>`;
    let msgIdx = 1;
    const msgTimer = setInterval(() => {
      const el = document.getElementById('story-loading');
      if (!el) { clearInterval(msgTimer); return; }
      el.querySelector('p').textContent = msgs[msgIdx % msgs.length];
      msgIdx++;
    }, 3000);
    loadDiv._msgTimer = msgTimer;
    storyDiv.appendChild(loadDiv);
    storyDiv.scrollTop = storyDiv.scrollHeight;

    // Global safety net: force-remove loading after 45s
    const safetyTimeout = setTimeout(() => {
      const el = document.getElementById('story-loading');
      if (el) {
        console.warn('[GameEngine] Loading stuck for 45s, auto-cleaning up');
        el.remove();
        if (this.state && !this.state.waitingForChoice) {
          this.state.waitingForChoice = true;
          document.getElementById('choice-bar').style.display = '';
        }
      }
    }, 45000);

    const sceneText = isOpening ? '' : (gs.storyLog.map(l => l.content || '').join('\n').slice(-1500));

    // ── Phase 5: Gather memory context for AI prompt enrichment ──
    const memoryContext = StateManager.getMemoryContextForPrompt(800);

    // SAFETY NET: sanitize p.relations — AI may have set string values like "2（初步信任）"
    // Backend ai_server.py does int(v) on these, which crashes on non-numeric strings
    Object.keys(p.relations).forEach(k => {
      const v = p.relations[k];
      if (typeof v === 'string') {
        const n = parseFloat(v) || 0;
        p.relations[k] = Math.round(n);
      } else if (typeof v !== 'number' || isNaN(v)) {
        p.relations[k] = 0;
      }
    });

    const payload = {
      genre: gs.genre, world_name: gs.worldName, world_desc: gs.world,
      era: gs.era, locations: gs.locations, factions: gs.factions, power_system: gs.powerSystem,
      narrative_style: gs.narrativeStyle,
      story_mode: gs.storyMode || 'free',
      film_start: window._filmStartPoint || '',
      film_plot_nodes: window._filmPlotNodes || [],
      mode_id: gs.modeId || 'default',
      plot_nodes: gs.plotNodes || [],
      player: {
        name: p.name, age: p.age, sex: p.sex, personality: p.personality,
        oneLine: p.oneLine, background: p.background, ability: p.ability, goal: p.goal,
        health: p.health, mood: p.mood,
        strength: p.stats?.strength||0, agility: p.stats?.agility||0, constitution: p.stats?.constitution||0,
        intelligence: p.stats?.intelligence||0, spirit: p.stats?.spirit||0, perception: p.stats?.perception||0,
        skills: p.skills, items: p.items,
        relations: p.relations,
      },
      choice: isOpening ? '这是故事的开端。请根据世界观和角色设定，写一个精彩的开场（500-1500字），引入主角、展示世界、埋下伏笔，随后给出第一次抉择。不要使用固定的"玉佩""传承""残魂"等元素，要根据实际的冒险类型和世界观来创作独特的开场。' : choiceText,
      chapter: gs.chapter, scene: gs.scene,
      scene_snapshot: gs.sceneSnapshot || '',
      history: p.history,
      story_log: sceneText,
      memory_context: memoryContext,   // Phase 5: 状态记忆上下文
    };

    try {
      // ── Streaming mode: use SSE for live text if enabled ──
      const useStream = localStorage.getItem('if-stream-mode') === 'true';
      let streamText = '';

      if (useStream) {
        try {
          const streamResp = await fetch('/story-stream?_=' + Date.now(), {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(180000),
          });
          if (streamResp.ok) {
            const reader = streamResp.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            const loadEl = document.getElementById('story-loading');
            if (loadEl) loadEl.querySelector('p').textContent = '正在接收实时故事流...';

            // Safety timeout: don't hang on SSE read forever
            const streamTimeout = setTimeout(() => {
              console.warn('[GameEngine] SSE stream read timeout (60s), cancelling');
              reader.cancel();
            }, 60000);

            try {
              while (true) {
                const {done, value} = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, {stream: true});
                const lines = buffer.split('\n');
                buffer = lines.pop();
                for (const line of lines) {
                  if (line.startsWith('data: ')) {
                    try {
                      const chunk = JSON.parse(line.slice(6));
                      if (chunk.text) {
                        streamText += chunk.text;
                        if (loadEl) loadEl.querySelector('p').textContent = streamText.slice(-200);
                      }
                      if (chunk.done) break;
                    } catch {}
                  }
                }
              }
            } finally {
              clearTimeout(streamTimeout);
            }
            if (streamText.length > 50) {
              // Streaming worked — now get structural data
              payload._streamed_text = streamText;
            }
          }
        } catch {}
      }

      const resp = await fetch('/story?_=' + Date.now(), {
        method: 'POST', headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-cache'},
        body: JSON.stringify(payload),
        cache: 'no-store',
        signal: AbortSignal.timeout(180000),
      });
      const data = await resp.json();
      const loadEl = document.getElementById('story-loading');
      if (loadEl) { loadEl.remove(); clearTimeout(safetyTimeout); }

      if (data.ok && data.story) {
        const cType = data.choice_type || 'normal';
        if (!isOpening && cType !== 'transition') gs.scene++;
        document.getElementById('chapter-label').textContent = isOpening ? '序章' : `第${gs.chapter}章`;
        document.getElementById('scene-label').textContent = `第${gs.scene}节`;
        const contDiv = document.createElement('div');
        contDiv.className = 'fade-in';
        contDiv.innerHTML = `<hr class="separator">${data.story.replace(/\n\n/g, '</p><p>').replace(/。\n/g, '。</p><p>').replace(/\n/g, '<br>')}`;
        storyDiv.appendChild(contDiv);
        gs.storyLog.push({ type:'narrative', content: data.story });
        contDiv.scrollIntoView({ block: 'start', behavior: 'instant' });

        // Glossary highlights (check toggle state)
        if (data.glossary && Object.keys(data.glossary).length > 0) {
          this.state.lastGlossary = data.glossary;
          if (this._glossaryOn !== false) {
            try { this._highlightGlossary(contDiv, data.glossary); } catch(e) { console.warn('Glossary highlight error:', e); }
          }
        }
        // Store scene snapshot for continuity
        if (data.scene_snapshot) {
          this.state.sceneSnapshot = data.scene_snapshot;
        }

        // Show undo button
        document.getElementById('undo-btn').style.display = 'inline-block';

        // Apply status updates from story (new characters, health, mood, items, skills discovered in narrative)
        if (data.status_updates) {
          this._applyStatusUpdates(data.status_updates);
        }

        // Chapter summary
        if (data.chapter_summary) {
          const sumDiv = document.createElement('div');
          sumDiv.className = 'fade-in';
          sumDiv.innerHTML = `<hr class="separator"><div style="background:var(--card);border:1px solid var(--accent);border-radius:8px;padding:12px;margin:8px 0;font-size:13px;color:var(--accent);"><strong>📖 章节回顾</strong><br>${data.chapter_summary}</div>`;
          storyDiv.appendChild(sumDiv);
        }

        const choices = data.choices || [];
        const choiceType = data.choice_type || 'normal';
        const diceFaces = data.dice_faces || 0;
        const chainGroups = data.chain_groups || [];
        if (choices.length >= 1 || chainGroups.length > 0) {
          this._presentChoices('剧情推进——做出你的选择', choices, choiceType, diceFaces, chainGroups);
        } else {
          this._showAPIError('AI返回的选项不足，请重试',
            () => { this.state.waitingForChoice = false; this._fetchStory('继续冒险', false); });
        }
      } else {
        // Server returned error — might be transient, retry once
        if (!payload._retried) {
          payload._retried = true;
          const loadEl = document.getElementById('story-loading');
          if (loadEl) loadEl.querySelector('p').textContent = '命运之线微微颤动，正在重试...';
          await new Promise(r => setTimeout(r, 2000));
          // Recurse with retry flag
          try {
            const resp2 = await fetch('/story?_=' + Date.now(), {
              method: 'POST', headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-cache'},
              body: JSON.stringify(payload), cache: 'no-store',
              signal: AbortSignal.timeout(180000),
            });
            const data2 = await resp2.json();
            const loadEl2 = document.getElementById('story-loading');
            if (loadEl2) { loadEl2.remove(); clearTimeout(safetyTimeout); }
            if (data2.ok && data2.story) {
              // Retry succeeded — inline the result (simplified dup of success path)
              if (!isOpening) gs.scene++;
              document.getElementById('chapter-label').textContent = isOpening ? '序章' : `第${gs.chapter}章`;
              document.getElementById('scene-label').textContent = `第${gs.scene}节`;
              const contDiv = document.createElement('div');
              contDiv.className = 'fade-in';
              contDiv.innerHTML = `<hr class="separator">${data2.story.replace(/\n\n/g, '</p><p>').replace(/。\n/g, '。</p><p>').replace(/\n/g, '<br>')}`;
              storyDiv.appendChild(contDiv);
              gs.storyLog.push({ type:'narrative', content: data2.story });
              document.getElementById('undo-btn').style.display = 'inline-block';
              if (data2.status_updates) this._applyStatusUpdates(data2.status_updates);
              const choices2 = data2.choices || [];
              if (choices2.length >= 3) {
                this._presentChoices('剧情推进——做出你的选择', choices2);
              } else {
                this._showAPIError('重试后AI返回选项仍不足，请稍后再试',
                  () => { this.state.waitingForChoice = false; this._fetchStory('继续冒险', false); });
              }
              return;
            }
          } catch(retryErr) {
            console.warn('Retry also failed:', retryErr.message);
          }
        }
        throw new Error(data.error || 'empty response');
      }
    } catch(e) {
      const loadEl = document.getElementById('story-loading');
      if (loadEl) { loadEl.remove(); clearTimeout(safetyTimeout); }
      this._showAPIError(`AI生成失败：${e.message.substring(0,100)}`,
        () => { this._fetchStory(choiceText, isOpening); });
    }
  },

  _showAPIError(msg, retryFn) {
    const storyDiv = document.getElementById('story-content');
    const div = document.createElement('div');
    div.className = 'fade-in';
    div.innerHTML = `<hr class="separator">
      <div style="background:var(--card);border:1px solid var(--danger);border-radius:8px;padding:16px;margin:8px 0;text-align:center;">
        <p style="color:var(--danger);font-size:14px;margin-bottom:8px;">⚠ ${msg}</p>
        <p style="color:var(--text-dim);font-size:12px;margin-bottom:12px;">请检查网络连接和API配置后重试</p>
        <button class="btn primary retry-btn" style="padding:8px 20px;">🔄 重新尝试</button>
      </div>`;
    storyDiv.appendChild(div);
    // Bind retry function via event listener (not inline onclick)
    const btn = div.querySelector('.retry-btn');
    btn.addEventListener('click', () => {
      div.remove();
      retryFn();
    });
    storyDiv.scrollTop = storyDiv.scrollHeight;
    UIManager.toast(msg, 'error');
  },

  _presentChoices(prompt, choices, choiceType, diceFaces, chainGroups) {
    choiceType = choiceType || 'normal';
    choices = choices || [];
    chainGroups = chainGroups || [];
    const validChoices = choices.filter(c => c.text && c.text.trim().length >= 2);
    const minRequired = choiceType === 'transition' || choiceType === 'dice' || choiceType === 'chain' ? 1 : 2;
    if (validChoices.length < minRequired && chainGroups.length === 0) {
      this._showAPIError(`AI选项不足(${validChoices.length}个)，请重试`,
        () => { this.state.waitingForChoice = false; this._fetchStory('继续冒险', false); });
      return;
    }
    this.state.currentChoices = validChoices; this.state.choicePrompt = prompt;
    this.state.waitingForChoice = true; this.state.choiceCount++;
    this.state.choiceMode = choiceType;
    this.state.chainGroups = chainGroups;
    this.state.chainIndex = 0;
    this.state.diceFaces = diceFaces;

    const choiceBar = document.getElementById('choice-bar');
    choiceBar.style.display = 'block';
    const container = document.getElementById('choices-container');
    container.innerHTML = '';

    const storyDiv = document.getElementById('story-content');
    const hintDiv = document.createElement('div');
    const typeLabel = {transition:'📖', chain:'⚡', dice:'🎲', normal:'⚡'}[choiceType]||'⚡';
    hintDiv.innerHTML = `<hr class="separator"><p class="system">${typeLabel} ${prompt}</p>`;
    hintDiv.className = 'fade-in'; storyDiv.appendChild(hintDiv);

    if (choiceType === 'dice') {
      this._renderDiceChoices(container, validChoices, diceFaces);
    } else if (choiceType === 'chain') {
      this._renderChainGroup(container, 0);
    } else {
      this._renderNormalChoices(container, validChoices, choiceType);
    }

    document.getElementById('custom-input').value = '';
  },

  _renderNormalChoices(container, choices, type) {
    const labels = 'ABCDEFGH'.split('');
    choices.forEach((c, i) => {
      const reqResult = this._checkRequirement(c);
      const btn = document.createElement('button');
      const classes = ['choice-btn', 'fade-in'];
      if (c.tag === 'recommended') classes.push('recommended');
      if (type === 'transition') classes.push('transition');
      if (!reqResult.ok) classes.push('disabled-choice');
      btn.className = classes.join(' ');
      btn.style.animationDelay = `${i*0.1}s`;
      btn.innerHTML = `<span class="choice-num">${labels[i]}</span>${c.text}${!reqResult.ok ? `<span style="color:var(--danger);font-size:10px;margin-left:4px;">(${reqResult.reason})</span>` : ''}`;
      if (reqResult.ok) {
        btn.onclick = () => this._handleChoice(i);
      } else {
        btn.title = reqResult.reason;
      }
      container.appendChild(btn);
    });
  },

  _renderDiceChoices(container, choices, faces) {
    faces = faces || 6;
    choices.forEach((c, i) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'dice-choice fade-in';
      wrapper.style.animationDelay = `${i*0.1}s`;
      wrapper.innerHTML = `<div style="display:flex;align-items:center;gap:8px;">
        <div style="flex:1;font-size:14px;">${c.text}</div>
        <button class="btn primary" style="padding:8px 16px;font-size:18px;min-width:60px;" onclick="GameEngine._handleDice(${i}, ${faces})">🎲 掷骰</button>
      </div>`;
      container.appendChild(wrapper);
    });
    SettingsPanel._restoreFonts();
  },

  _handleDice(idx, faces) {
    const roll = Math.floor(Math.random() * faces) + 1;
    UIManager.toast(`🎲 掷出 ${roll} 点！`, 'success');
    const choice = this.state.currentChoices[idx];
    const modified = { text: `${choice.text}（🎲 ${roll}点）`, tag: choice.tag, effects: { ...(choice.effects||{}), dice_roll: roll } };
    this.state.currentChoices[idx] = modified;
    this._handleChoice(idx);
  },

  _renderChainGroup(container, groupIdx) {
    const groups = this.state.chainGroups;
    if (groupIdx >= groups.length) { UIManager.toast('连锁结束', 'success'); this.state.waitingForChoice = false; document.getElementById('choice-bar').style.display='none'; return; }
    const group = groups[groupIdx];
    this.state.chainIndex = groupIdx;
    const labels = 'ABCDEFGH'.split('');
    container.innerHTML = `<div style="font-size:11px;color:var(--gold);margin-bottom:6px;">⚡ 第${groupIdx+1}步（共${groups.length}步）</div>`;
    group.forEach((c, i) => {
      const reqResult = this._checkRequirement(c);
      const btn = document.createElement('button');
      const classes = ['choice-btn', 'fade-in'];
      if (c.tag === 'recommended') classes.push('recommended');
      if (!reqResult.ok) classes.push('disabled-choice');
      btn.className = classes.join(' ');
      btn.style.animationDelay = `${i*0.1}s`;
      btn.innerHTML = `<span class="choice-num">${labels[i]}</span>${c.text}${!reqResult.ok ? `<span style="color:var(--danger);font-size:10px;margin-left:4px;">(${reqResult.reason})</span>` : ''}`;
      if (reqResult.ok) {
        btn.onclick = () => this._handleChainPick(groupIdx, i);
      } else {
        btn.title = reqResult.reason;
      }
      container.appendChild(btn);
    });
  },

  _handleChainPick(groupIdx, choiceIdx) {
    const group = this.state.chainGroups[groupIdx];
    const choice = group[choiceIdx];
    // Apply effects immediately
    this._applyEffects(choice.effects || {});
    // Show selection in story
    const storyDiv = document.getElementById('story-content');
    const div = document.createElement('div');
    div.innerHTML = `<p class="action fade-in">▸ ${choice.text}</p>`;
    storyDiv.appendChild(div);
    // Render next group or finish
    const nextIdx = groupIdx + 1;
    if (nextIdx < this.state.chainGroups.length) {
      setTimeout(() => { const container = document.getElementById('choices-container'); if (container) this._renderChainGroup(container, nextIdx); }, 300);
    } else {
      this.state.waitingForChoice = false;
      document.getElementById('choice-bar').style.display = 'none';
      UIManager.updateAllStatus();
      // Auto-trigger next story fetch
      this._fetchStory('连锁选择结束，继续剧情', false);
    }
  },

  _checkRequirement(choice) {
    const reqs = choice.requires || {};
    const stats = this.state.player.stats || {};
    for (const [name, minVal] of Object.entries(reqs)) {
      const curVal = stats[name];
      if (curVal === undefined || curVal < minVal) {
        return { ok: false, reason: `${name}不足(需要≥${minVal})` };
      }
    }
    return { ok: true, reason: '' };
  },

  _applyEffects(effects) {
    if (!effects) return;
    const p = this.state.player; const msg = [];
    const add = (txt) => msg.push(txt);
    // Health & mood changes
    if (effects.health) { p.health = this._cleanStatusText(effects.health); add(`健康: ${p.health}`); }
    if (effects.mood) { p.mood = this._cleanStatusText(effects.mood); add(`心情: ${p.mood}`); }
    // Dynamic stats from AI-generated layout (show name only, no numeric delta)
    if (p.statsLayout && p.statsLayout.stats) {
      p.statsLayout.stats.forEach(s => {
        if (effects[s.id]) {
          p.stats[s.id] = (p.stats[s.id] || s.value) + effects[s.id];
          add(`${this._cleanStatusText(s.name)}`);
        }
      });
    }
    // Legacy stat names still supported
    const legacyMap = {'strength':'力量','agility':'敏捷','constitution':'体质','intelligence':'智力','spirit':'精神','perception':'感知'};
    Object.entries(legacyMap).forEach(([k,v]) => {
      if (effects[k]) { p.stats[k] = (p.stats[k]||15) + effects[k]; }
    });
    if (effects.skills) { effects.skills.forEach(s => { if (!p.skills.find(x=>x.name===s.name)) p.skills.push(s); }); add(`习得: ${effects.skills.map(s=>s.name).join(', ')}`); }

    // ── Item tracking via StateManager (with AI-garbage-name filtering) ──
    if (effects.items) {
      effects.items.forEach(it => {
        const cleanName = this._validateItemName(it.name, it.desc);
        if (!cleanName) return;  // skip garbage items
        it.name = cleanName;
        // Add to StateManager item tracker
        StateManager.itemTracker.addItem({
          id: it.id || `item_${it.name}_${Date.now()}`,
          name: it.name,
          type: it.type || 'misc',
          quantity: it.qty || 1,
          description: it.desc || '',
        });

        // Also update legacy p.items array for backward compatibility
        const e = p.items.find(x=>x.name===it.name);
        if(e) e.qty+=it.qty;
        else p.items.push({...it});
      });
      add(`获得: ${effects.items.filter(i=>this._validateItemName(i.name,i.desc)).map(i=>`${i.name} x${i.qty}`).join(', ')}`);
    }

    if (effects.relations) {
      Object.entries(effects.relations).forEach(([k,v]) => {
        this._relAdd(k, v);

        // Sync to StateManager character graph with impact analysis
        const impact = StateManager.characterGraph.calculateImpact({
          from: 'player',
          to: k,
          relationType: this._inferRelationType(v),
          value: v,
          reason: '关系变化效果',
          source: 'effect',
        });
      });
    }
    // New character introductions from story
    if (effects.new_characters) {
      effects.new_characters.forEach(c => {
        if (!p.relations[c.name]) { this._relAdd(c.name, c.intimacy || 0); }
        this._relSetMeta(c.name, { relation: c.relation||'路人', background: c.background||'' });

        // Add to StateManager character graph
        StateManager.characterGraph.addCharacter(c.name, {
          name: c.name,
          type: 'npc',
          metadata: { relation: c.relation || '路人', background: c.background || '' }
        });

        // Update relationship in graph
        StateManager.characterGraph.updateRelationship(
          'player',
          c.name,
          '认识',
          c.intimacy || 0,
          { reason: '初次结识' }
        );

        add(`结识: ${c.name}`);
      });
    }
    if (msg.length > 0) {
      const storyDiv = document.getElementById('story-content');
      const effDiv = document.createElement('div');
      effDiv.innerHTML = `<p class="system">${msg.join(' | ')}</p>`;
      effDiv.className = 'fade-in'; storyDiv.appendChild(effDiv);
    }
    UIManager.updateAllStatus();
  },

  _applyStatusUpdates(updates) {
    // Apply narrative-driven status changes from server
    const p = this.state.player;
    if (updates.health) p.health = this._cleanStatusText(updates.health);
    if (updates.mood) p.mood = this._cleanStatusText(updates.mood);
    // New characters found in story
    if (updates.new_characters) {
      updates.new_characters.forEach(c => {
        this._relAdd(c.name, c.intimacy || 0);
        this._relSetMeta(c.name, { relation: c.relation || '路人', background: c.background || '' });

        // Sync to StateManager character graph
        StateManager.characterGraph.addCharacter(c.name, {
          name: c.name,
          type: 'npc',
          metadata: { relation: c.relation || '路人', background: c.background || '' }
        });
        StateManager.characterGraph.updateRelationship('player', c.name, '认识', c.intimacy || 0, {
          reason: '剧情中结识',
          source: 'story',
        });
      });
    }
    // Relationship changes from story
    if (updates.relation_changes) {
      Object.entries(updates.relation_changes).forEach(([name, val]) => {
        this._relAdd(name, val);

        // Sync to StateManager character graph with impact analysis
        StateManager.characterGraph.calculateImpact({
          from: 'player',
          to: name,
          relationType: this._inferRelationType(val),
          value: val,
          reason: '剧情导致关系变化',
          source: 'story_update',
        });
      });
    }
    // New skills/abilities discovered in story
    if (updates.new_skills) {
      updates.new_skills.forEach(s => {
        const existing = p.skills.find(x => x.name === s.name);
        if (existing) { existing.level = Math.max(existing.level || 1, s.level || 1); }
        else p.skills.push({ name: s.name, level: s.level || 1, desc: s.desc || '' });
      });
    }
    // Skill level ups
    if (updates.skill_levels) {
      updates.skill_levels.forEach(s => {
        const existing = p.skills.find(x => x.name === s.name);
        if (existing) existing.level = (existing.level || 1) + (s.delta || 1);
      });
    }
    // Skill evolutions (old skill → new skill)
    if (updates.skill_evolutions) {
      updates.skill_evolutions.forEach(ev => {
        const idx = p.skills.findIndex(x => x.name === ev.old);
        if (idx >= 0) {
          const oldSkill = p.skills[idx];
          p.skills[idx] = { name: ev.new, level: (oldSkill.level || 1) + 1, desc: ev.desc || oldSkill.desc };
        }
      });
    }
    // New items found (with AI-garbage-name filtering)
    if (updates.new_items) {
      updates.new_items.forEach(it => {
        const cleanName = this._validateItemName(it.name, it.desc);
        if (!cleanName) return;  // skip garbage items
        it.name = cleanName;
        const existing = p.items.find(x => x.name === it.name);
        if (existing) { existing.qty += (it.qty || 1); }
        else { p.items.push({ name: it.name, qty: it.qty || 1, desc: it.desc || '' }); }
      });
    }
    // Items consumed/used
    if (updates.consumed_items) {
      updates.consumed_items.forEach(it => {
        const existing = p.items.find(x => x.name === it.name);
        if (existing) {
          existing.qty -= (it.qty || 1);
          if (existing.qty <= 0) p.items = p.items.filter(x => x.name !== it.name);
        }
      });
    }
    // Items lost/destroyed
    if (updates.lost_items) {
      updates.lost_items.forEach(it => {
        const existing = p.items.find(x => x.name === it.name);
        if (existing) {
          existing.qty -= (it.qty || 1);
          if (existing.qty <= 0) p.items = p.items.filter(x => x.name !== it.name);
        }
      });
    }
    // Skills lost
    if (updates.lost_skills) {
      updates.lost_skills.forEach(name => {
        p.skills = p.skills.filter(s => s.name !== name);
      });
    }
    // Current location
    if (updates.current_location) {
      p.currentLocation = updates.current_location;
      document.getElementById('topbar-subtitle').textContent = '· ' + updates.current_location;
    }
    // Direct stat changes (体力: -5, 生命值: -2, 灵力: +10, etc.)
    if (updates.stat_changes) {
      Object.entries(updates.stat_changes).forEach(([name, delta]) => {
        if (p.stats[name] !== undefined) {
          p.stats[name] += delta;
        }
      });
    }
    // Foreshadow tracking
    if (updates.foreshadows) {
      updates.foreshadows.forEach(f => { if (!p.foreshadows.includes(f)) p.foreshadows.push(f); });
    }
    if (updates.foreshadows_resolved) {
      p.foreshadows = p.foreshadows.filter(f => !updates.foreshadows_resolved.includes(f));
    }
    // Cap at 5 to avoid prompt bloat
    if (p.foreshadows.length > 5) p.foreshadows = p.foreshadows.slice(-5);

    // Strip junk items from state (safety net — uses same validation as _validateItemName)
    p.items = p.items.filter(it => this._validateItemName(it.name, it.desc) !== null);
    UIManager.updateAllStatus();
  },

  _checkLevelUp() {
    // Level-up removed — advancement is now narrative-driven, not numeric
    // Stats change via AI-generated effects based on story context
  },

  applyAIContent() {
    const content = document.getElementById('ai-content-in').value.trim();
    const choicesRaw = document.getElementById('ai-choices-in').value.trim();
    if (!content) { UIManager.toast('请粘贴AI生成的剧情', 'warning'); return; }
    const storyDiv = document.getElementById('story-content');
    const div = document.createElement('div');
    div.className = 'fade-in';
    div.innerHTML = `<hr class="separator"><p style="color:var(--accent);font-size:12px;">AI剧情 —</p>${content.replace(/\n/g,'<br>')}`;
    storyDiv.appendChild(div);
    this.state.storyLog.push({ type:'ai-content', content });
    if (choicesRaw) {
      const lines = choicesRaw.split('\n').filter(l=>l.trim());
      const choices = lines.map(line => { const isRec=line.startsWith('*'); return { text:isRec?line.substring(1).trim():line.trim(), tag:isRec?'recommended':'', effects:{ exp:20 } }; });
      if (choices.length) setTimeout(() => this._presentChoices('AI生成的抉择…', choices), 800);
    } else {
      this._showAPIError('AI生成选项解析失败，请重试',
        () => { this.state.waitingForChoice = false; this._fetchStory('继续冒险', false); });
    }
    UIManager.hideModal('ai-modal');
    UIManager.toast('AI剧情已注入！', 'success');
    storyDiv.scrollTop = storyDiv.scrollHeight;
  },

  _highlightGlossary(container, glossary) {
    const GLOW_COLORS = {
      '地点': '#c9a050', '建筑': '#d4843a', '人物': '#5b8def', '物品': '#22c55e',
      '技能': '#a855f7', '能力': '#e04090', '事件': '#f59e0b'
    };
    const entries = Object.entries(glossary).sort((a, b) => b[0].length - a[0].length);
    if (entries.length === 0) return;

    // Step 1: protect HTML tags so we never mangle them
    const tagMap = [];
    let html = container.innerHTML.replace(/<[^>]+>/g, m => { tagMap.push(m); return `\x01${tagMap.length-1}\x02`; });

    // Step 2: encode every glossary term into a unique marker (longest first)
    const markerMap = new Map();
    entries.forEach(([term, info], i) => {
      const color = GLOW_COLORS[info.category] || '#c9a050';
      const marker = `\x03GLOSS_${i}\x04`;
      markerMap.set(marker, { term, desc: info.desc, color });
      html = html.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), marker);
    });

    // Step 3: decode — all occurrences → glow spans
    markerMap.forEach((data, marker) => {
      html = html.replace(new RegExp(marker, 'g'),
        `<span class="glossary-glow" title="${data.desc}" style="--glow-color:${data.color};color:${data.color};">${data.term}</span>`
      );
    });

    // Step 4: restore HTML tags
    html = html.replace(/\x01(\d+)\x02/g, (_, idx) => tagMap[parseInt(idx)] || '');
    container.innerHTML = html;
  },

  _glossaryOn: localStorage.getItem('if-glossary-on') !== '0',

  toggleGlossary() {
    this._glossaryOn = !this._glossaryOn;
    localStorage.setItem('if-glossary-on', this._glossaryOn ? '1' : '0');
    const btn = document.getElementById('glossary-toggle');
    if (btn) {
      btn.style.color = this._glossaryOn ? 'var(--accent)' : 'var(--text-dim)';
      btn.style.borderColor = this._glossaryOn ? 'var(--accent)' : 'var(--border)';
    }
    this._refreshGlossary();
  },

  _refreshGlossary() {
    const storyDiv = document.getElementById('story-content');
    const contDivs = storyDiv.querySelectorAll('.fade-in');
    contDivs.forEach(contDiv => {
      // Rebuild plain text from any existing glow spans
      contDiv.querySelectorAll('.glossary-glow').forEach(span => {
        const txt = span.textContent;
        span.replaceWith(document.createTextNode(txt));
      });
      // Re-apply glossary if enabled
      if (this._glossaryOn && this.state.lastGlossary) {
        try { this._highlightGlossary(contDiv, this.state.lastGlossary); } catch(e) {}
      }
    });
  }
};

// ============================