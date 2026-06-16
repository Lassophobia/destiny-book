// ============================
// UI MANAGER
// ============================

import { GameEngine } from './game_engine.js';

export const UIManager = {
  showLoading(title, subtitle) {
    // Remove any existing loading overlay
    this.hideLoading();

    const o = document.createElement('div');
    o.id = 'shared-loading-overlay';
    o.style.cssText = 'position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;flex-direction:column;';

    // Canvas for hourglass
    const canvas = document.createElement('canvas');
    const SIZE = 140; // canvas size
    canvas.width = SIZE * 2; // retina
    canvas.height = SIZE * 2;
    canvas.style.cssText = `width:${SIZE}px;height:${SIZE}px;margin-bottom:20px;`;

    o.appendChild(canvas);
    o.insertAdjacentHTML('beforeend', `
      <p style="color:var(--gold-light);font-size:16px;margin-bottom:6px;animation:fate-pulse 2s ease-in-out infinite;">${title || '命运之书正在推演…'}</p>
      <p style="color:var(--text-dim);font-size:13px;margin-bottom:16px;">${subtitle || '请稍候'}</p>
      <div style="position:relative;width:180px;height:2px;background:var(--border);border-radius:1px;overflow:hidden;">
        <div style="position:absolute;top:0;height:100%;background:linear-gradient(90deg,transparent,var(--gold),var(--gold-light),var(--gold),transparent);animation:fate-bar 2s ease-in-out infinite;"></div>
      </div>`);

    document.body.appendChild(o);

    // ── Hourglass animation state ──
    const ctx = canvas.getContext('2d');
    const S = SIZE * 2; // internal coordinate space
    const CX = S / 2;
    const CY = S / 2;

    // Hourglass geometry params (in canvas coordinates)
    const totalH = S * 0.72;   // total hourglass height
    const bulbW = S * 0.38;    // max width of top/bottom bulb
    const neckW = S * 0.04;    // neck width
    const neckH = S * 0.06;    // neck height
    const capH = S * 0.05;     // top/bottom cap height
    const pillarW = S * 0.025; // pillar width
    const capOverhang = S * 0.04; // cap overhang beyond bulb

    const topY = CY - totalH / 2;
    const botY = CY + totalH / 2;
    const neckTopY = CY - neckH / 2;
    const neckBotY = CY + neckH / 2;

    // Flip timing
    const flipDuration = 0.8;      // seconds for flip
    const idleDuration = 2.0;      // seconds of idle between flips

    // State
    let flipAngle = 0;       // current rotation in radians
    let phase = 'idle';      // 'idle' | 'flipping'
    let phaseTime = 0;
    let lastTime = null;
    let animId = null;
    let flipStartAngle = 0;  // angle at start of flip

    // ── Helper: draw hourglass shape path (symmetric about CY) ──
    function hourglassPath(ctx, top, bottom, maxW, neckW, neckTop, neckBot) {
      const halfW = maxW / 2;
      const halfNeck = neckW / 2;
      const curveBulge = maxW * 0.15; // how much the sides bulge outward

      ctx.beginPath();
      // Start at top-left of top cap
      ctx.moveTo(-halfW, top);
      // Top edge (left to right)
      ctx.lineTo(halfW, top);
      // Right side: top bulb → neck
      ctx.bezierCurveTo(
        halfW + curveBulge, top + (neckTop - top) * 0.55,
        halfNeck + 2, neckTop - (neckTop - top) * 0.15,
        halfNeck, neckTop
      );
      // Neck right side
      ctx.lineTo(halfNeck, neckBot);
      // Right side: neck → bottom bulb
      ctx.bezierCurveTo(
        halfNeck + 2, neckBot + (bottom - neckBot) * 0.15,
        halfW + curveBulge, neckBot + (bottom - neckBot) * 0.45,
        halfW, bottom
      );
      // Bottom edge
      ctx.lineTo(-halfW, bottom);
      // Left side: bottom bulb → neck
      ctx.bezierCurveTo(
        -halfW - curveBulge, neckBot + (bottom - neckBot) * 0.45,
        -halfNeck - 2, neckBot + (bottom - neckBot) * 0.15,
        -halfNeck, neckBot
      );
      // Neck left side
      ctx.lineTo(-halfNeck, neckTop);
      // Left side: neck → top bulb
      ctx.bezierCurveTo(
        -halfNeck - 2, neckTop - (neckTop - top) * 0.15,
        -halfW - curveBulge, top + (neckTop - top) * 0.55,
        -halfW, top
      );
      ctx.closePath();
    }

    // ── Main draw function ──
    function draw() {
      ctx.clearRect(0, 0, S, S);
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(flipAngle);

      const halfTotalH = totalH / 2;

      // ── Draw glass shell ──
      // Glass body
      hourglassPath(ctx,
        -halfTotalH + capH, halfTotalH - capH,
        bulbW, neckW,
        -neckH / 2, neckH / 2
      );
      const glassGrad = ctx.createLinearGradient(-bulbW / 2, 0, bulbW / 2, 0);
      glassGrad.addColorStop(0, 'rgba(180,160,120,0.08)');
      glassGrad.addColorStop(0.3, 'rgba(200,180,140,0.12)');
      glassGrad.addColorStop(0.5, 'rgba(220,200,160,0.06)');
      glassGrad.addColorStop(0.7, 'rgba(200,180,140,0.12)');
      glassGrad.addColorStop(1, 'rgba(180,160,120,0.08)');
      ctx.fillStyle = glassGrad;
      ctx.fill();
      // Glass border
      ctx.strokeStyle = 'rgba(200,170,100,0.5)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Glass highlight (left side reflection)
      ctx.save();
      ctx.beginPath();
      const hlX = -bulbW * 0.28;
      ctx.moveTo(hlX - 3, -halfTotalH + capH + 15);
      ctx.quadraticCurveTo(hlX - 8, -neckH / 2, hlX - 2, -neckH / 2);
      ctx.quadraticCurveTo(hlX - 8, neckH / 2, hlX - 3, halfTotalH - capH - 15);
      ctx.quadraticCurveTo(hlX + 2, neckH / 2, hlX + 2, -neckH / 2);
      ctx.quadraticCurveTo(hlX + 2, -neckH / 2, hlX - 3, -halfTotalH + capH + 15);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,240,0.08)';
      ctx.fill();
      ctx.restore();

      // ── Draw metal frame ──
      // Top cap
      const capExtend = bulbW / 2 + capOverhang;
      drawCap(ctx, -halfTotalH, capExtend, capH, true);
      // Bottom cap
      drawCap(ctx, halfTotalH - capH, capExtend, capH, false);
      // Pillars
      drawPillars(ctx, -halfTotalH, halfTotalH, capExtend, pillarW);

      ctx.restore();
    }

    function drawCap(ctx, y, halfW, h, isTop) {
      ctx.save();
      const grad = ctx.createLinearGradient(0, y, 0, y + h);
      if (isTop) {
        grad.addColorStop(0, '#d4a840');
        grad.addColorStop(0.3, '#c89830');
        grad.addColorStop(0.7, '#b08020');
        grad.addColorStop(1, '#987018');
      } else {
        grad.addColorStop(0, '#987018');
        grad.addColorStop(0.3, '#b08020');
        grad.addColorStop(0.7, '#c89830');
        grad.addColorStop(1, '#d4a840');
      }
      ctx.fillStyle = grad;

      // Rounded rectangle for cap
      const r = 4;
      ctx.beginPath();
      ctx.moveTo(-halfW + r, y);
      ctx.lineTo(halfW - r, y);
      ctx.quadraticCurveTo(halfW, y, halfW, y + r);
      ctx.lineTo(halfW, y + h - r);
      ctx.quadraticCurveTo(halfW, y + h, halfW - r, y + h);
      ctx.lineTo(-halfW + r, y + h);
      ctx.quadraticCurveTo(-halfW, y + h, -halfW, y + h - r);
      ctx.lineTo(-halfW, y + r);
      ctx.quadraticCurveTo(-halfW, y, -halfW + r, y);
      ctx.closePath();
      ctx.fill();

      // Cap highlight line
      ctx.strokeStyle = 'rgba(255,220,120,0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-halfW + 6, y + 2);
      ctx.lineTo(halfW - 6, y + 2);
      ctx.stroke();

      // Cap edge
      ctx.strokeStyle = 'rgba(120,90,30,0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.restore();
    }

    function drawPillars(ctx, topY, botY, capHalfW, pw) {
      ctx.save();
      const pillarInset = capHalfW - pw / 2 - 4;
      const positions = [-pillarInset, pillarInset];

      for (const x of positions) {
        const grad = ctx.createLinearGradient(x - pw / 2, 0, x + pw / 2, 0);
        grad.addColorStop(0, '#a07818');
        grad.addColorStop(0.3, '#c89830');
        grad.addColorStop(0.5, '#d4a840');
        grad.addColorStop(0.7, '#c89830');
        grad.addColorStop(1, '#a07818');
        ctx.fillStyle = grad;
        ctx.fillRect(x - pw / 2, topY, pw, botY - topY);

        // Pillar highlight
        ctx.strokeStyle = 'rgba(255,220,120,0.15)';
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(x - pw / 4, topY + 4);
        ctx.lineTo(x - pw / 4, botY - 4);
        ctx.stroke();
      }
      ctx.restore();
    }

    // ── Animation loop ──
    function animate(now) {
      if (!lastTime) lastTime = now;
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      phaseTime += dt;

      switch (phase) {
        case 'idle':
          if (phaseTime >= idleDuration) {
            phase = 'flipping';
            phaseTime = 0;
            flipStartAngle = flipAngle;
          }
          break;
        case 'flipping': {
          const t = Math.min(1, phaseTime / flipDuration);
          // Ease in-out for smooth flip
          const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          flipAngle = flipStartAngle - eased * Math.PI; // negative = counterclockwise
          if (t >= 1) {
            // Snap angle to nearest π (clean up floating point drift)
            flipAngle = Math.round(flipAngle / Math.PI) * Math.PI;
            phase = 'idle';
            phaseTime = 0;
          }
          break;
        }
      }

      draw();
      animId = requestAnimationFrame(animate);
    }

    // Store animation ID for cleanup
    this._loadingAnimId = requestAnimationFrame(animate);
  },

  hideLoading() {
    const o = document.getElementById('shared-loading-overlay');
    if (o) o.remove();
    if (this._loadingAnimId) {
      cancelAnimationFrame(this._loadingAnimId);
      this._loadingAnimId = null;
    }
  },
  updateAllStatus() {
    const p = GameEngine.state.player;
    if (!GameEngine.state.gameStarted) return;
    document.getElementById('s-name').textContent = p.name;
    document.getElementById('s-sex').textContent = p.sex;
    document.getElementById('s-age').textContent = `${p.age}岁`;
    document.getElementById('s-health').textContent = p.health || '健康';
    document.getElementById('s-mood').textContent = p.mood || '平淡';
    document.getElementById('s-chapter').textContent = `第${GameEngine.state.chapter}章`;

    // Health color coding
    const healthEl = document.getElementById('s-health');
    const healthColors = {'健康':'var(--success)','轻伤':'#d4a040','重伤':'var(--danger)','中毒':'#c080ff','濒死':'#ff4444'};
    healthEl.style.color = healthColors[p.health] || 'var(--text)';
    const moodEl = document.getElementById('s-mood');
    const moodColors = {'开心':'var(--success)','平淡':'var(--text)','冷漠':'var(--text-dim)','愤怒':'var(--danger)','悲伤':'#5b8def','抑郁':'#8080c0'};
    moodEl.style.color = moodColors[p.mood] || 'var(--text)';

    // Dynamic attributes from AI-generated layout
    const layout = p.statsLayout;
    const attrSection = document.getElementById('sec-attrs');
    const attrDiv = document.getElementById('s-attributes');
    if (layout && layout.stats && layout.stats.length > 0) {
      const barItems = [];
      const numItems = [];
      layout.stats.forEach(s => {
        const val = p.stats[s.id] !== undefined ? p.stats[s.id] : s.value;
        const max = s.max || 100;
        const desc = s.desc || '';
        const title = desc ? `title="${desc.replace(/"/g,'&quot;')}"` : '';
        if (s.display === 'bar') {
          const pct = Math.min(100, (val/max*100));
          barItems.push(`<div class="stat-row" ${title}><span class="stat-label">${s.name}</span><span class="stat-value">${Math.floor(val)}/${max}</span></div>
            <div class="bar-wrap" ${title}><div class="bar-fill bar-animated" style="width:${pct}%;background:linear-gradient(90deg,#2a4060,var(--accent));"></div></div>`);
        } else {
          numItems.push(`<div class="stat-row" ${title}><span class="stat-label">${s.name}</span><span class="stat-value">${Math.floor(val)}</span></div>`);
        }
      });
      attrDiv.innerHTML = barItems.join('') + (barItems.length && numItems.length ? '<hr style="border-color:var(--border);margin:4px 0;">' : '') + numItems.join('');
      attrSection.style.display = (barItems.length + numItems.length) > 0 ? '' : 'none';
    } else {
      attrSection.style.display = 'none';
    }

    // Tiered relationship display
    const meta = p.relationsMeta || {};
    const currentChapter = GameEngine.state.chapter;
    const relLabel = (val) => {
      if (val >= 80) return '挚友';
      if (val >= 50) return '亲密';
      if (val >= 20) return '友好';
      if (val >= -10) return '中立';
      if (val >= -30) return '冷淡';
      if (val >= -60) return '敌视';
      return '死敌';
    };
    const relEntries = Object.entries(p.relations).map(([name, val]) => {
      const m = meta[name] || {};
      const starred = m.starred || false;
      const lastSeen = m.lastSeen || 0;
      const tier = starred || Math.abs(val) >= 30 ? 'important'
        : (currentChapter - lastSeen <= 2 ? 'recent' : 'archived');
      return { name, val, tier, starred, meta: m };
    }).sort((a,b) => {
      if (a.starred !== b.starred) return b.starred ? -1 : 1;
      return Math.abs(b.val) - Math.abs(a.val);
    });

    if (relEntries.length === 0) {
      document.getElementById('s-relations').innerHTML = '<span style="color:var(--text-dim);font-size:12px;">暂无关系</span>';
    } else {
      const tiers = [
        { key: 'important', label: '★ 重要人物', alwaysShow: true },
        { key: 'recent', label: '▼ 近期接触', alwaysShow: false },
        { key: 'archived', label: '▶ 过往路人', alwaysShow: false },
      ];
      let html = '';
      tiers.forEach(({key, label, alwaysShow}) => {
        const group = relEntries.filter(e => e.tier === key);
        if (group.length === 0) return;
        if (alwaysShow) {
          html += `<div class="rel-tier-label" style="font-size:10px;color:var(--gold);margin:6px 0 2px;cursor:default;">${label}</div>`;
        } else {
          html += `<div class="rel-tier-label" style="font-size:10px;color:var(--text-dim);margin:6px 0 2px;cursor:pointer;" onclick="this.nextElementSibling.style.display=this.nextElementSibling.style.display==='none'?'':'none';this.textContent=this.textContent.replace('▶','▼').replace('▼','▶');">${label}</div>`;
          html += `<div class="rel-tier-group" style="${key==='archived'?'display:none':''}">`;
        }
        const groupHtml = group.map(({name, val, starred, meta:m}) => {
          const cls = val>=30?'positive':val<=-10?'negative':'neutral';
          const w = Math.min(100, Math.abs(val));
          const label = relLabel(val);
          const bg = m.background || m.relation || '';
          const titleParts = [`${name}：${label}（亲密度${val}）`, bg, starred?'已标记':''].filter(Boolean);
          return `<div class="relation-row" title="${titleParts.join('\n').replace(/"/g,'&quot;')}" ${starred?'style="border-left:2px solid var(--gold);padding-left:6px;"':''}>
            <span>${starred?'⭐':''}${name}</span><span style="font-size:10px;color:var(--text-dim);">${label}</span>
            <div class="rel-bar"><div class="rel-fill ${cls}" style="width:${w}%"></div></div>
            <span style="font-size:11px;color:${val>=0?'var(--success)':'var(--danger)'}">${val>0?'+'+val:val}</span>
          </div>`;
        }).join('');
        html += groupHtml;
        if (!alwaysShow && (key === 'recent' || key === 'archived')) html += '</div>';
      });
      document.getElementById('s-relations').innerHTML = html;
    }

    const questEl = document.getElementById('s-quests');
    if (questEl) questEl.innerHTML = p.quests.map(q => `<div class="quest-item ${q.status==='complete'?'complete':''}"><div class="q-title">${q.title}</div><div class="q-desc">${q.desc}</div></div>`).join('') || '<span style="color:var(--text-dim);font-size:12px;">暂无任务</span>';
  },

  toggleAIModal() {
    const modal = document.getElementById('ai-modal');
    if (modal.classList.contains('hidden')) {
      document.getElementById('ai-context-out').value = this._buildAIContext();
      document.getElementById('ai-content-in').value = '';
      document.getElementById('ai-choices-in').value = '';
      modal.classList.remove('hidden');
    } else modal.classList.add('hidden');
  },

  _buildAIContext() {
    const gs = GameEngine.state; const p = gs.player;
    return `【冒险类型】${gs.genre||'未设定'}
【世界观】
概述: ${gs.world}
时代: ${gs.era||'未设定'}
地点: ${gs.locations||'未设定'}
势力: ${gs.factions||'未设定'}
能力体系: ${gs.powerSystem||'未设定'}

【主角信息】
姓名: ${p.name} | 年龄: ${p.age} | 性别: ${p.sex}
性格: ${p.personality||'未设定'}
定位: ${p.oneLine||'未设定'}
背景: ${p.background||'未设定'}
能力: ${p.ability||'未设定'}
目标: ${p.goal||'未设定'}
健康: ${p.health||'健康'} | 心情: ${p.mood||'平淡'}
属性: ${Object.entries(p.stats||{}).map(([k,v])=>`${k}:${v}`).join(' ')}
技能: ${p.skills.map(s=>`${s.name}${s.level?' Lv'+s.level:''}`).join(', ')||'无'}
物品: ${p.items.map(i=>`${i.name}x${i.qty}`).join(', ')||'无'}
关系: ${Object.entries(p.relations).map(([k,v])=>`${k}(${v>0?'+'+v:v})`).join(', ')||'无'}
任务: ${p.quests.filter(q=>q.status==='active').map(q=>q.title).join(', ')||'无'}

【当前进度】第${gs.chapter}章 第${gs.scene}节 | 选择次数: ${gs.choiceCount}
【最近历史】${p.history.slice(-5).map((h,i)=>`\n${i+1}. ${h.choice}`).join('')}

请根据以上完整设定，生成下一段剧情内容（300-500字），并给出3-5个选项供主角选择。
选项格式：每行一个，推荐的选项前加*号。
剧情应综合考虑主角属性、技能、物品、关系和当前目标。`;
  },

  copyAIContext() { const ctx=document.getElementById('ai-context-out'); ctx.select(); document.execCommand('copy'); this.toast('上下文已复制！', 'success'); },
  hideModal(id) { document.getElementById(id).classList.add('hidden'); },
  showModal(id) { document.getElementById(id).classList.remove('hidden'); },
  toast(msg,type) { const t=document.getElementById('toast'); t.textContent=msg; t.className=type+' show'; const dur=type==='error'?15000:2500; setTimeout(()=>{t.className='';},dur); },
  toggleSection(id) {
    const sec = document.getElementById(id);
    sec.classList.toggle('collapsed');
    const collapsed = sec.classList.contains('collapsed');
    const stored = JSON.parse(localStorage.getItem('if-collapsed') || '{}');
    stored[id] = collapsed;
    localStorage.setItem('if-collapsed', JSON.stringify(stored));
  },
  restoreCollapse() {
    const stored = JSON.parse(localStorage.getItem('if-collapsed') || '{}');
    Object.entries(stored).forEach(([id, collapsed]) => {
      if (collapsed) document.getElementById(id)?.classList.add('collapsed');
    });
  },
  changeFontSize(delta) {
    const el = document.getElementById('story-content');
    const current = parseFloat(getComputedStyle(el).fontSize) || 15;
    const next = Math.max(12, Math.min(22, current + delta));
    el.style.fontSize = next + 'px';
    localStorage.setItem('if-font-size', next);
  },
};

// ============================