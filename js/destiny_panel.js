// ============================
// DESTINY PANEL - 命运之眼可视化仪表板
// ============================
// Phase 6: UI Visualization Panels for StateManager data

import { stateEvents } from './state.js';

const DestinyPanel = {
  _open: false,
  _activeTab: 'timeline',
  _graphAnimId: null,

  // ── Init: bind events, add HTML ──
  init() {
    // Listen for state updates to auto-refresh
    // IMPORTANT: wrap in try-catch + rAF to prevent ANY panel error from breaking game flow
    stateEvents.on('state:recorded', () => {
      if (!this._open) return;
      try {
        requestAnimationFrame(() => { if (this._open) this.refresh(); });
      } catch(e) {
        console.error('[DestinyPanel] state:recorded handler error:', e);
      }
    });
    stateEvents.on('changed', () => {
      if (!this._open) return;
      try {
        requestAnimationFrame(() => { if (this._open) this.refresh(); });
      } catch(e) {
        console.error('[DestinyPanel] changed handler error:', e);
      }
    });
  },

  toggle() {
    if (this._open) { this.close(); return; }
    this.open();
  },

  open() {
    this._open = true;
    let panel = document.getElementById('destiny-panel');
    if (!panel) {
      try { this._injectHTML(); } catch(e) { console.error('[DestinyPanel] _injectHTML error:', e); }
      panel = document.getElementById('destiny-panel');
    }
    if (panel) panel.classList.remove('hidden');

    // ── Sync game state into StateManager (backfill items/characters that may not be tracked) ──
    try { this._syncFromGameState(); } catch(e) { console.error('[DestinyPanel] sync error:', e); }

    this.switchTab(this._activeTab);
    // Animate in
    requestAnimationFrame(() => {
      try {
        const inner = panel.querySelector('.destiny-inner');
        if (inner) inner.style.opacity = '1';
      } catch(e) {}
    });
  },

  close() {
    this._open = false;
    const panel = document.getElementById('destiny-panel');
    if (panel) panel.classList.add('hidden');
    if (this._graphAnimId) { cancelAnimationFrame(this._graphAnimId); this._graphAnimId = null; }
  },

  // ── Backfill: sync GameEngine.state.player data into StateManager trackers ──
  _syncFromGameState() {
    if (!window.GameEngine || !window.GameEngine.state || !window.StateManager) return;
    const p = window.GameEngine.state.player;
    const sm = window.StateManager;
    if (!p) return;

    // Sync items → itemTracker
    if (sm.itemTracker && sm.itemTracker.addItem && p.items && p.items.length > 0) {
      const existingIds = new Set(Object.keys(sm.itemTracker.items || {}));
      p.items.forEach(it => {
        const id = it.id || ('sync_' + it.name);
        if (!existingIds.has(id)) {
          try { sm.itemTracker.addItem({ id: id, name: it.name, type: it.type || 'misc', quantity: it.qty || it.quantity || 1, description: it.desc || '' }); } catch(e) {}
        }
      });
    }

    // Sync relations → characterGraph
    if (sm.characterGraph && sm.characterGraph.addCharacter && p.relations) {
      // Ensure player node exists with current name
      if (!sm.characterGraph.nodes['player'] && p.name) {
        try { sm.characterGraph.addCharacter('player', { name: p.name, type: 'player' }); } catch(e) {}
      }
      // Add characters from relations
      Object.keys(p.relations).forEach(name => {
        if (name === 'player') return;
        if (!sm.characterGraph.nodes[name]) {
          try { sm.characterGraph.addCharacter(name, { name: name, type: 'npc', metadata: {} }); } catch(e) {}
        }
        // Ensure relationship edge exists
        const edgeKey = 'player::' + name;
        if (!sm.characterGraph.edges[edgeKey]) {
          const rv = p.relations[name];
          const val = typeof rv === 'number' ? rv : ((rv && rv.value !== undefined) ? rv.value : 0);
          try { sm.characterGraph.updateRelationship('player', name, '认识', val, { source: 'sync' }); } catch(e) {}
        }
      });
    }
  },

  switchTab(tabId) {
    this._activeTab = tabId;
    // Highlight tab buttons
    document.querySelectorAll('.destiny-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    // Show/hide panels
    document.querySelectorAll('.destiny-panel-content').forEach(pc => {
      pc.style.display = pc.id === 'destiny-' + tabId ? '' : 'none';
    });
    // Always re-render the active tab's content (data may have changed since last view)
    switch (tabId) {
      case 'timeline': this._renderTimeline(); break;
      case 'graph': this._renderGraph(); break;
      case 'inventory': this._renderInventory(); break;
      case 'causal': this._renderCausalChain(); break;
      case 'search': this._renderSearch(); break;
    }
  },

  // ── Refresh all visible data ──
  refresh() {
    try {
      switch (this._activeTab) {
        case 'timeline': this._renderTimeline(); break;
        case 'graph': this._renderGraph(); break;
        case 'inventory': this._renderInventory(); break;
        case 'causal': this._renderCausalChain(); break;
        case 'search': this._renderSearch(); break;
      }
      this._updateStatsBar();
    } catch(e) {
      console.error('[DestinyPanel] refresh error:', e);
    }
  },

  // ── Inline stats in header ──
  _updateStatsBar() {
    const sm = window.StateManager;
    if (!sm) return;
    const bar = document.getElementById('destiny-stats-inline');
    if (!bar) return;

    const stmCount = sm.shortTermMemory ? sm.shortTermMemory.getAll().length : 0;
    // causalChain.nodes is a Map (has .size), edges is an Array (has .length)
    const ccNodes = sm.causalChain && sm.causalChain.nodes ? sm.causalChain.nodes.size : 0;
    const ccLinks = sm.causalChain && sm.causalChain.edges ? sm.causalChain.edges.length : 0;
    // characterGraph.nodes is a plain {} Object
    const charCount = sm.characterGraph && sm.characterGraph.nodes ? Object.keys(sm.characterGraph.nodes).length : 0;
    // itemTracker.items is a plain {} Object
    const itemCount = sm.itemTracker && sm.itemTracker.items ? Object.keys(sm.itemTracker.items).length : 0;

    bar.innerHTML = [
      stmCount + '记忆',
      charCount + '角色',
      itemCount + '物品',
      ccNodes + '因果节点',
      ccLinks + '链接',
    ].join(' · ');
  },

  // ════════════════════════════════
  // TAB 1: MEMORY TIMELINE
  // ════════════════════════════════
  _renderTimeline() {
    const container = document.getElementById('destiny-timeline');
    if (!container) return;
    const sm = window.StateManager;

    let html = '';
    const noData = '<div style="text-align:center;padding:40px;color:var(--text-dim);"><p style="font-size:28px;margin-bottom:12px;">📭</p><p>暂无记忆数据</p><p style="font-size:11px;margin-top:4px;">开始游戏后，你的每个选择都会在这里留下痕迹</p></div>';

    if (!sm || !sm.shortTermMemory) { container.innerHTML = noData; return; }

    const memories = sm.shortTermMemory.getAll().slice().reverse(); // newest first
    if (memories.length === 0) { container.innerHTML = noData; return; }

    html += '<div class="timeline-list">';
    memories.forEach((mem, idx) => {
      const turn = mem.turn || '?';
      const eventText = (mem.event || mem.choice || '(空事件)').slice(0, 120);
      const choiceText = mem.choice ? ('▸ ' + mem.choice.slice(0, 60)) : '';
      const importance = mem.importance !== undefined ? mem.importance : 0.1;
      const importanceColor = importance >= 0.5 ? '#e8c97a' : importance >= 0.3 ? '#c9a050' : importance >= 0.1 ? '#8888a0' : '#555566';
      const importanceLabel = importance >= 0.5 ? '关键' : importance >= 0.3 ? '重要' : importance >= 0.1 ? '普通' : '琐碎';

      // Tags display
      const tags = (mem.tags || []).slice(0, 3);
      const chars = (mem.characters || []).slice(0, 3);
      const loc = mem.location || '';
      const items = (mem.items || []).slice(0, 2);

      const metaParts = [];
      if (chars.length) metaParts.push('<span class="tl-tag tl-char">👤 ' + chars.join(', ') + '</span>');
      if (loc) metaParts.push('<span class="tl-tag tl-loc">📍 ' + loc + '</span>');
      if (items.length) metaParts.push('<span class="tl-tag tl-item">🎒 ' + items.join(', ') + '</span>');
      if (tags.length) metaParts.push('<span class="tl-tag tl-keyword">#' + tags.join(' #') + '</span>');

      html += '<div class="timeline-entry" style="animation-delay:' + (idx * 0.05) + 's">' +
        '<div class="tl-dot" style="border-color:' + importanceColor + ';background:' + importanceColor + '20;"></div>' +
        '<div class="tl-content">' +
          '<div class="tl-header">' +
            '<span class="tl-turn">#' + turn + '</span>' +
            (mem.timestamp ? '<span class="tl-time">' + new Date(mem.timestamp).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}) + '</span>' : '') +
          '</div>' +
          (choiceText ? '<div class="tl-choice" style="color:var(--gold-light);">▸ ' + choiceText + '</div>' : '') +
          '<div class="tl-event">' + eventText + (eventText.length >= 120 ? '…' : '') + '</div>' +
          (metaParts.length ? '<div class="tl-meta">' + metaParts.join('') + '</div>' : '') +
        '</div>' +
      '</div>';
    });
    html += '</div>';
    container.innerHTML = html;
  },

  // ════════════════════════════════
  // TAB 2: CHARACTER GRAPH (Canvas)
  // ════════════════════════════════
  _renderGraph() {
    const canvas = document.getElementById('destiny-graph-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const sm = window.StateManager;

    // Canvas size (retina) — use offsetWidth for hidden elements that become visible
    const dpr = window.devicePixelRatio || 1;
    const parent = canvas.parentElement;
    const rect = parent.getBoundingClientRect();
    // Safeguard: if parent is hidden (display:none), rect.width is 0; use offsetWidth as fallback
    const w = Math.max(rect.width, parent.offsetWidth || 600);
    const h = Math.max(360, rect.height || parent.offsetHeight || 400);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.scale(dpr, dpr);

    // Clear
    ctx.fillStyle = '#0a0a14';
    ctx.fillRect(0, 0, w, h);

    if (!sm || !sm.characterGraph || !sm.characterGraph.nodes || Object.keys(sm.characterGraph.nodes).length === 0) {
      // ── Fallback: build graph from GameEngine.state.player.relations ──
      const hasFallbackData = window.GameEngine && window.GameEngine.state && window.GameEngine.state.player;
      if (hasFallbackData) {
        const p = window.GameEngine.state.player;
        const fbNodes = {};
        const fbEdges = [];
        // Player node
        fbNodes['player'] = { id: 'player', name: p.name || '玩家', type: 'player' };
        // Characters from relations
        const rels = p.relations || {};
        Object.keys(rels).forEach(name => {
          if (name === 'player') return;
          fbNodes[name] = { id: name, name: name, type: 'npc' };
          const rv = rels[name];
          const val = (typeof rv === 'number') ? rv : (rv && rv.value !== undefined ? rv.value : 0);
          const rType = (typeof rv === 'object' && rv.relation) ? rv.relation : (val > 30 ? '盟友' : val > 0 ? '认识' : '陌生人');
          fbEdges.push({ from: 'player', to: name, relationType: rType, value: val });
        });
        // Characters from items/other context — at minimum show player
        this._drawGraphCanvas(ctx, w, h, fbNodes, fbEdges);
        return;
      }
      ctx.fillStyle = '#555566';
      ctx.font = '14px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('暂无角色关系数据', w / 2, h / 2);
      ctx.font = '11px sans-serif';
      ctx.fillStyle = '#3a3a50';
      ctx.fillText('游戏过程中遇到的角色会出现在这里', w / 2, h / 2 + 24);
      return;
    }

    const nodes = sm.characterGraph.nodes;
    // CharacterGraph.edges is a plain Object {"from->to": edgeData}, NOT an Array
    const edgesRaw = sm.characterGraph.edges || {};
    const relations = {};

    // Build edge list from characterGraph edges (Object.entries)
    Object.entries(edgesRaw).forEach(([key, e]) => {
      const relKey = (e.from || '') + '::' + (e.to || '');
      relations[relKey] = { from: e.from, to: e.to, relationType: e.type || e.relationType || 'unknown', value: e.value || 0 };
    });

    this._drawGraphCanvas(ctx, w, h, nodes, relations);
  },

  // ── Shared canvas drawing logic for character graph (used by both main path and fallback) ──
  _drawGraphCanvas(ctx, w, h, nodes, relations) {

    const names = Object.keys(nodes);
    const cx = w / 2, cy = h / 2;
    const radius = Math.min(w, h) * 0.35;

    // Position player at center, others around in a circle
    const positions = {};
    names.forEach((name, i) => {
      if (name === 'player') {
        positions[name] = { x: cx, y: cy };
      } else {
        const angle = (Math.PI * 2 * i) / (names.length - (names.includes('player') ? 1 : 0)) - Math.PI / 2;
        positions[name] = {
          x: cx + radius * Math.cos(angle),
          y: cy + radius * Math.sin(angle)
        };
      }
    });

    // Simple force-directed iteration (relaxed)
    const iterations = 30;
    for (let iter = 0; iter < iterations; iter++) {
      // Repulsion between all pairs
      for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) {
          const ni = names[i], nj = names[j];
          let dx = positions[nj].x - positions[ni].x;
          let dy = positions[nj].y - positions[ni].y;
          let dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const force = 800 / (dist * dist);
          const fx = dx / dist * force;
          const fy = dy / dist * force;
          if (ni !== 'player') { positions[ni].x -= fx; positions[ni].y -= fy; }
          if (nj !== 'player') { positions[nj].x += fx; positions[nj].y += fy; }
        }
      }
      // Attraction along edges
      Object.values(relations).forEach(rel => {
        if (!positions[rel.from] || !positions[rel.to]) return;
        let dx = positions[rel.to].x - positions[rel.from].x;
        let dy = positions[rel.to].y - positions[rel.from].y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = (dist - radius * 0.7) * 0.05;
        const fx = dx / dist * force;
        const fy = dy / dist * force;
        if (rel.from !== 'player') { positions[rel.from].x += fx; positions[rel.from].y += fy; }
        if (rel.to !== 'player') { positions[rel.to].x -= fx; positions[rel.to].y -= fy; }
      });
      // Keep player at center
      if (positions['player']) { positions['player'].x = cx; positions['player'].y = cy; }
    }

    // Draw edges
    Object.values(relations).forEach(rel => {
      const p1 = positions[rel.from];
      const p2 = positions[rel.to];
      if (!p1 || !p2) return;

      const val = rel.value || 0;
      const absVal = Math.min(Math.abs(val), 100);
      const isPos = val > 0;
      const alpha = 0.15 + absVal / 200;

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = isPos ?
        'rgba(76,199,124,' + alpha + ')' :
        'rgba(224,85,85,' + alpha + ')';
      ctx.lineWidth = Math.max(0.5, absVal / 25);
      ctx.stroke();

      // Edge label at midpoint
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      ctx.font = '9px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isPos ? 'rgba(76,199,124,' + (alpha + 0.2) + ')' : 'rgba(224,85,85,' + (alpha + 0.2) + ')';
      const label = (rel.relationType || '').slice(0, 6) || (val > 0 ? '+' + val : String(val));
      ctx.fillText(label, mx, my);
    });

    // Draw nodes
    names.forEach(name => {
      const pos = positions[name];
      const node = nodes[name];
      const isPlayer = name === 'player';
      const r = isPlayer ? 22 : 16;
      const displayName = (node.displayName || node.name || name).slice(0, 8);

      // Glow for player
      if (isPlayer) {
        const glowGrad = ctx.createRadialGradient(pos.x, pos.y, r, pos.x, pos.y, r * 2.5);
        glowGrad.addColorStop(0, 'rgba(201,160,80,0.25)');
        glowGrad.addColorStop(1, 'rgba(201,160,80,0)');
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r * 2.5, 0, Math.PI * 2);
        ctx.fillStyle = glowGrad;
        ctx.fill();
      }

      // Node circle
      const nodeGrad = ctx.createRadialGradient(pos.x - r * 0.3, pos.y - r * 0.3, 0, pos.x, pos.y, r);
      if (isPlayer) {
        nodeGrad.addColorStop(0, '#f5d76e');
        nodeGrad.addColorStop(1, '#c9a050');
      } else {
        nodeGrad.addColorStop(0, '#3a4a6a');
        nodeGrad.addColorStop(1, '#1a2a4a');
      }
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
      ctx.fillStyle = nodeGrad;
      ctx.fill();
      ctx.strokeStyle = isPlayer ? '#e8c97a' : 'rgba(201,160,80,0.4)';
      ctx.lineWidth = isPlayer ? 2 : 1;
      ctx.stroke();

      // Node label
      ctx.font = (isPlayer ? 'bold ' : '') + '11px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = isPlayer ? '#e8c97a' : '#d0c8b8';
      ctx.fillText(displayName, pos.x, pos.y + r + 5);
    });
  },  // end _drawGraphCanvas

  // ════════════════════════════════
  // TAB 3: ITEM INVENTORY
  // ════════════════════════════════
  _renderInventory() {
    const container = document.getElementById('destiny-inventory');
    if (!container) return;
    const sm = window.StateManager;

    // ── Primary: StateManager itemTracker ──
    let allItems = [];
    if (sm && sm.itemTracker && sm.itemTracker.getAllItems) {
      allItems = sm.itemTracker.getAllItems();
    }

    // ── Fallback: sync from GameEngine.state.player.items (items may exist in player state but not yet in tracker) ──
    if (allItems.length === 0 && window.GameEngine && window.GameEngine.state && window.GameEngine.state.player) {
      const pItems = window.GameEngine.state.player.items || [];
      if (pItems.length > 0) {
        // Use game engine's validation to filter garbage
        const validator = window.GameEngine._validateItemName
          ? (name, desc) => window.GameEngine._validateItemName(name, desc)
          : (name) => (name && name.trim().length >= 2 && name.trim().length <= 14 ? name : null);
        allItems = pItems.filter(it => validator(it.name, it.desc) !== null).map(it => ({
          id: it.id || ('p_' + it.name),
          name: it.name,
          type: it.type || 'misc',
          quantity: it.quantity || it.qty || 1,
          description: it.description || it.desc || '',
          state: it.state || '',
          tags: it.tags || [],
        }));
        // Also backfill into StateManager for future consistency
        if (sm && sm.itemTracker && sm.itemTracker.addItem) {
          pItems.forEach(it => {
            const clean = validator(it.name, it.desc);
            if (!clean) return;
            try { sm.itemTracker.addItem({ id: it.id||('sync_'+clean), name:clean, type:it.type||'misc', quantity:it.qty||it.quantity||1, description:it.desc||'' }); } catch(e){}
          });
        }
      }
    }

    // Final garbage filter on displayed items (defense in depth)
    const itemValidator = (window.GameEngine && window.GameEngine._validateItemName)
      ? (it) => window.GameEngine._validateItemName(it.name, it.description || it.desc || '')
      : (it) => (it.name && it.name.trim().length >= 2 && it.name.trim().length <= 14 ? true : false);
    allItems = allItems.filter(it => itemValidator(it));
    const itemsByType = {};
    allItems.forEach(item => {
      const type = item.type || 'misc';
      if (!itemsByType[type]) itemsByType[type] = [];
      itemsByType[type].push(item);
    });

    if (Object.keys(itemsByType).length === 0) {
      container.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-dim);"><p style="font-size:28px;margin-bottom:12px;">🎒</p><p>背包空空如也</p></div>';
      return;
    }

    const typeConfig = {
      weapon:   { icon: '⚔', label: '武器', color: '#e05555' },
      armor:    { icon: '🛡', label: '护甲', color: '#5b8def' },
      key:      { icon: '🔑', label: '关键道具', color: '#c9a050' },
      artifact: { icon: '✦', label: '神器/宝物', color: '#c080ff' },
      consumable:{ icon: '🧪', label: '消耗品', color: '#22c997' },
      misc:     { icon: '📦', label: '杂项', color: '#8888a0' },
      tool:     { icon: '🔧', label: '工具', color: '#d4a040' },
    };

    let html = '<div class="inv-grid">';
    Object.entries(itemsByType).forEach(([type, items]) => {
      const cfg = typeConfig[type] || typeConfig.misc;
      html += '<div class="inv-type-group">' +
        '<div class="inv-type-header" style="color:' + cfg.color + ';">' + cfg.icon + ' ' + cfg.label + ' (' + items.length + ')</div>';

      items.forEach(item => {
        const qty = item.quantity || item.qty || 1;
        const state = item.state ? ('<span class="inv-state">' + item.state + '</span>') : '';
        const desc = item.description ? ('<span class="inv-desc" title="' + item.description.replace(/"/g, '&quot;') + '">' + item.description.slice(0, 40) + (item.description.length > 40 ? '…' : '') + '</span>') : '';
        const tags = (item.tags || []).map(t => '<span class="inv-tag">' + t + '</span>').join('');

        html += '<div class="inv-item">' +
          '<div class="inv-item-icon">' + cfg.icon + '</div>' +
          '<div class="inv-item-info">' +
            '<div class="inv-item-name">' + item.name + (qty > 1 ? '<span class="inv-qty">x' + qty + '</span>' : '') + '</div>' +
            desc + state +
            (tags ? '<div class="inv-tags">' + tags + '</div>' : '') +
          '</div>' +
        '</div>';
      });
      html += '</div>';
    });
    html += '</div>';
    container.innerHTML = html;
  },

  // ════════════════════════════════
  // TAB 4: CAUSAL CHAIN
  // ════════════════════════════════
  _renderCausalChain() {
    const container = document.getElementById('destiny-causal');
    if (!container) return;
    const sm = window.StateManager;

    if (!sm || !sm.causalChain || !sm.causalChain.nodes || sm.causalChain.nodes.size === 0) {
      container.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-dim);"><p style="font-size:28px;margin-bottom:12px;">\u26D3</p><p>暂无因果链数据</p><p style="font-size:11px;margin-top:4px;">每个选择都会在因果链中留下印记</p></div>';
      return;
    }

    // Collect and sort nodes by timestamp
    const nodeList = Array.from(sm.causalChain.nodes.values()).sort((a, b) =>
      (a.timestamp || 0) - (b.timestamp || 0)
    );

    // Build adjacency map from edges (CausalChain.edges is Array, uses causeId/effectId)
    const childrenMap = {};  // parentId -> [childIds]
    if (sm.causalChain.edges && Array.isArray(sm.causalChain.edges)) {
      sm.causalChain.edges.forEach(edge => {
        const pid = edge.causeId || edge.from;
        const cid = edge.effectId || edge.to;
        if (!pid || !cid) return;
        if (!childrenMap[pid]) childrenMap[pid] = [];
        childrenMap[pid].push({ to: cid, strength: edge.strength || 0.5, desc: edge.description || '' });
      });
    }

    // Find root nodes (no incoming edges)
    const hasIncoming = new Set();
    if (sm.causalChain.edges && Array.isArray(sm.causalChain.edges)) {
      sm.causalChain.edges.forEach(e => { hasIncoming.add(e.effectId || e.to); });
    }
    const roots = nodeList.filter(n => !hasIncoming.has(n.id));

    let html = '<div class="cc-container">';

    // Summary stats
    const stats = sm.causalChain.getStats ? sm.causalChain.getStats() : {};
    html += '<div class="cc-summary">' +
      '<span>\u26D3 节点: <b>' + (stats.totalNodes || nodeList.length) + '</b></span>' +
      '<span>\u27A1 链接: <b>' + (stats.totalEdges || (sm.causalChain.edges ? sm.causalChain.edges.length : 0)) + '</b></span>' +
      '<span>\u2605 高重要: <b>' + nodeList.filter(n => (n.importance||0) > 0.3).length + '</b></span>' +
    '</div>';

    // Render tree-like chain
    function renderNode(node, depth) {
      const importance = node.importance || 0;
      const isHighImportance = importance > 0.3;
      const isCritical = importance > 0.6;
      const borderColor = isCritical ? '#e05555' : isHighImportance ? '#c9a050' : '#2a2a4a';
      const bgColor = isCritical ? 'rgba(224,85,85,0.08)' : isHighImportance ? 'rgba(201,160,80,0.08)' : 'transparent';
      const leftMargin = depth * 24;
      const desc = (node.description || node.type || '未知').slice(0, 100);
      const turnInfo = node.turn !== undefined ? ('<span class="cc-turn">T' + node.turn + '</span>') : '';
      const impTag = importance > 0.01 ? ('<span class="cc-imp" style="color:' + (isCritical?'#e05555':isHighImportance?'#c9a050':'#8888a0') + ';">\u2605' + importance.toFixed(2) + '</span>') : '';

      const childEdges = childrenMap[node.id] || [];

      let h = '<div class="cc-node" style="margin-left:' + leftMargin + 'px;border-left-color:' + borderColor + ';background:' + bgColor + ';">' +
        '<div class="cc-node-header">' +
          '<span class="cc-dot" style="background:' + (isCritical?'#e05555':isHighImportance?'#c9a050':'#555566') + ';"></span>' +
          '<span class="cc-desc">' + desc + '</span>' +
          '<span class="cc-meta">' + turnInfo + impTag + '</span>' +
        '</div>';

      // Metadata details (expandable)
      if (node.metadata) {
        const md = node.metadata;
        const parts = [];
        if (md.choiceText) parts.push('<span class="cc-md">\u25B6 ' + md.choiceText.slice(0, 50) + '</span>');
        if (node.characters && node.characters.length) parts.push('<span class="cc-md">\u{1F465} ' + node.characters.slice(0,3).join(', ') + '</span>');
        if (node.items && node.items.length) parts.push('<span class="cc-md">\u{1F392} ' + node.items.slice(0,3).join(', ') + '</span>');
        if (parts.length) h += '<div class="cc-details">' + parts.join('') + '</div>';
      }

      h += '</div>'; // cc-node close

      // Render children
      childEdges.sort((a,b) => b.strength - a.strength).forEach(ce => {
        const childNode = nodeList.find(n => n.id === ce.to);
        if (childNode) {
          // Connection line label
          h += '<div class="cc-edge-label" style="margin-left:' + (leftMargin + 14) + 'px;">' +
            '<span class="cc-arrow">\u2192</span>' +
            '<span class="cc-edge-desc">' + (ce.desc || ce.relationType || '影响') + '</span>' +
            '<span class="cc-edge-str" style="width:' + Math.round((ce.strength||0.5)*100) + '%;"></span>' +
          '</div>';
          h += renderNode(childNode, depth + 1);
        }
      });

      return h;
    }

    // Render from each root
    if (roots.length === 0 && nodeList.length > 0) {
      // No clear root, just show flat list
      nodeList.forEach(node => {
        html += renderNode(node, 0);
      });
    } else {
      roots.forEach(root => {
        html += renderNode(root, 0);
      });
    }

    html += '</div>';
    container.innerHTML = html;
  },

  // ════════════════════════════════
  // TAB 5: SEMANTIC SEARCH
  // ════════════════════════════════
  _renderSearch() {
    const container = document.getElementById('destiny-search');
    if (!container) return;
    const sm = window.StateManager;

    // Search UI with input box and results area
    const currentQuery = container.dataset.query || '';

    let html =
      '<div class="search-input-wrap">' +
        '<input type="text" id="dp-search-input" class="dp-search-input" value="' + currentQuery.replace(/"/g, '&quot;') + '" placeholder="搜索记忆关键词（如：战斗、某角色名、地点）…" onkeydown="if(event.key===\'Enter\')DestinyPanel.doSearch()">' +
        '<button class="btn primary dp-search-btn" onclick="DestinyPanel.doSearch()">\u{1F50D} 搜索</button>' +
      '</div>' +
      '<div id="dp-search-results"></div>';

    container.innerHTML = html;

    // Auto-execute if there's a query
    if (currentQuery) this.doSearch();
  },

  async doSearch() {
    const input = document.getElementById('dp-search-input');
    const resultsDiv = document.getElementById('dp-search-results');
    if (!input || !resultsDiv) return;

    const query = input.value.trim();
    const container = document.getElementById('destiny-search');
    if (container) container.dataset.query = query;

    if (!query) {
      resultsDiv.innerHTML = '<div class="search-empty">请输入关键词搜索</div>';
      return;
    }

    const sm = window.StateManager;
    if (!sm || !sm.longTermMemory) {
      resultsDiv.innerHTML = '<div class="search-empty">长期记忆未初始化</div>';
      return;
    }

    resultsDiv.innerHTML = '<div class="search-loading">\u267B 搜索中...</div>';

    try {
      const allResults = await sm.longTermMemory.search(query, 15);
      if (!allResults || allResults.length === 0) {
        resultsDiv.innerHTML = '<div class="search-empty">\u{1F50D} 未找到匹配「<b>' + query + '</b>」的记忆</div>';
        return;
      }

      // ── Build structured knowledge card from search results ──
      const chars = new Set();
      const locations = new Set();
      const items = new Set();
      const mentions = [];

      allResults.forEach(r => {
        (r.characters || []).forEach(c => chars.add(c));
        if (r.location) locations.add(r.location);
        (r.items || []).forEach(i => items.add(i));
        mentions.push({
          turn: r.turn || '?',
          event: (r.event || r.choice || '').slice(0, 120),
          importance: r.importance || 0,
          time: r.timestamp ? new Date(r.timestamp).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'}) : '',
        });
      });

      // Generate a brief summary from the top result
      const topResult = allResults[0];
      const summary = (topResult.event || topResult.choice || '').slice(0, 200);

      let html = '<div class="search-knowledge-card">' +
        // Card header
        '<div class="skc-header">' +
          '<span class="skc-keyword">\uD83D\uDD0D ' + query + '</span>' +
          '<span class="skc-count">相关记忆 ' + allResults.length + ' 条</span>' +
        '</div>' +

        // Summary
        (summary ?
          '<div class="skc-summary"><span class="skc-label">\uD83D\uDCDD 简介</span><p>' + summary + (summary.length >= 200 ? '…' : '') + '</p></div>'
        : '') +

        // Associated entities
        '<div class="skc-entities">';
      if (chars.size > 0) {
        html += '<div class="skc-entity-row"><span class="skc-label">\u{1F465} 关联人物</span><span class="skc-entity-tags">' +
          Array.from(chars).map(c => '<span class="skc-tag skc-char">' + c + '</span>').join('') + '</span></div>';
      }
      if (locations.size > 0) {
        html += '<div class="skc-entity-row"><span class="skc-label">\u{1F4CD} 关联地点</span><span class="skc-entity-tags">' +
          Array.from(locations).map(l => '<span class="skc-tag skc-loc">' + l + '</span>').join('') + '</span></div>';
      }
      if (items.size > 0) {
        html += '<div class="skc-entity-row"><span class="skc-label">\u{1F4E6} 相关物品</span><span class="skc-entity-tags">' +
          Array.from(items).map(i => '<span class="skc-tag skc-item">' + i + '</span>').join('') + '</span></div>';
      }
      html += '</div>'; // end .skc-entities

      // Mention timeline
      if (mentions.length > 0) {
        html += '<div class="skc-mentions"><span class="skc-label">\uD83D\uDCC5 提及记录 (' + mentions.length + '次)</span>';
        mentions.slice(0, 8).forEach((m, i) => {
          const impColor = m.importance >= 0.5 ? '#e8c97a' : m.importance >= 0.3 ? '#c9a050' : 'var(--text-dim)';
          html += '<div class="skc-mention" style="animation-delay:' + (i * 0.04) + 's">' +
            '<span class="skc-m-dot" style="background:' + impColor + ';"></span>' +
            '<span class="skc-m-turn">#' + m.turn + '</span>' +
            '<span class="skc-m-text">' + m.event + (m.event.length >= 120 ? '…' : '') + '</span>' +
            (m.time ? '<span class="skc-m-time">' + m.time + '</span>' : '') +
          '</div>';
        });
        if (mentions.length > 8) {
          html += '<div class="skc-more">… 还有 ' + (mentions.length - 8) + ' 条记录</div>';
        }
        html += '</div>'; // end .skc-mentions
      }

      html += '</div>'; // end .search-knowledge-card
      resultsDiv.innerHTML = html;
    } catch(e) {
      resultsDiv.innerHTML = '<div class="search-error">搜索出错: ' + (e.message || '未知错误') + '</div>';
    }
  },

  // ── Inject HTML into page ──
  _injectHTML() {
    const panelHTML =
      '<div id="destiny-panel" class="modal-overlay" style="z-index:250;background:rgba(0,0,0,0.88);" onclick="if(event.target===this)DestinyPanel.close()">' +
        '<div class="destiny-inner" style="opacity:0;transition:opacity .3s ease;">' +

          /* Header (with inline stats — no separate stats bar) */
          '<div class="destiny-header">' +
            '<div style="display:flex;align-items:center;gap:8px;">' +
              '<h3 style="color:var(--gold);font-size:16px;margin:0;display:flex;align-items:center;gap:8px;">' +
                '<span style="font-size:22px;">\u{1F441}\uFE0F</span> 命运之眼' +
              '</h3>' +
              '<span id="destiny-stats-inline" style="font-size:11px;color:var(--text-dim);"></span>' +
            '</div>' +
            '<button class="btn" onclick="DestinyPanel.close()" style="padding:4px 10px;">\u2715</button>' +
          '</div>' +

          /* Tab bar */
          '<div class="destiny-tabs">' +
            '<button class="destiny-tab-btn active" data-tab="timeline" onclick="DestinyPanel.switchTab(\'timeline\')">\uD83D\uDCDD 记忆</button>' +
            '<button class="destiny-tab-btn" data-tab="graph" onclick="DestinyPanel.switchTab(\'graph\')">\uD83D\uDD17 关系图</button>' +
            '<button class="destiny-tab-btn" data-tab="inventory" onclick="DestinyPanel.switchTab(\'inventory\')">\uD83D\uDCB2 物品</button>' +
            '<button class="destiny-tab-btn" data-tab="causal" onclick="DestinyPanel.switchTab(\'causal\')">\u26D3 因果链</button>' +
            '<button class="destiny-tab-btn" data-tab="search" onclick="DestinyPanel.switchTab(\'search\')">\uD83D\uDD0D 搜索</button>' +
          '</div>' +

          /* Panel content areas */
          '<div class="destiny-body">' +
            '<div id="destiny-timeline" class="destiny-panel-content"></div>' +
            '<div id="destiny-graph" class="destiny-panel-content" style="display:none;padding:0;">' +
              '<canvas id="destiny-graph-canvas" style="width:100%;height:400px;display:block;"></canvas>' +
              '<div style="padding:8px 16px;font-size:11px;color:var(--text-dim);text-align:center;border-top:1px solid var(--border);">力导向布局 \u2014 距离越近关系越紧密 | 边颜色=正(绿)/负(红) | 边粗细=亲密度</div>' +
            '</div>' +
            '<div id="destiny-inventory" class="destiny-panel-content" style="display:none;"></div>' +
            '<div id="destiny-causal" class="destiny-panel-content" style="display:none;"></div>' +
            '<div id="destiny-search" class="destiny-panel-content" style="display:none;"></div>' +
          '</div>' +

        '</div>' +
      '</div>';

    document.body.insertAdjacentHTML('beforeend', panelHTML);
  },
};

window.DestinyPanel = DestinyPanel;
export default DestinyPanel;
