// ============================
// SAO EXPLOSION EFFECT
// Shared module for the "Link Start!" meteor animation
// ============================

/**
 * Launch SAO-style meteor explosion animation.
 * @param {Object} options
 * @param {HTMLElement} [options.scaleTarget] - Element to scale from 0→1 during animation
 * @param {Function} [options.onComplete] - Called when animation finishes
 */
export function saoExplosion({ scaleTarget, onComplete } = {}) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;z-index:602;pointer-events:none;';
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const CX = canvas.width / 2;
  const CY = canvas.height / 2;
  const startTime = performance.now();

  // ── 5-color dark palette ──
  const palette = [
    { r: 140, g: 50,  b: 50  }, // 暗红
    { r: 160, g: 130, b: 50  }, // 暗金
    { r: 50,  g: 120, b: 70  }, // 暗绿
    { r: 40,  g: 70,  b: 160 }, // 深蓝
    { r: 100, g: 50,  b: 140 }, // 暗紫
  ];

  // Helper: slightly brighter version of a color (for head)
  function brighten(c, pct) {
    return {
      r: Math.min(255, Math.floor(c.r * (1 + pct))),
      g: Math.min(255, Math.floor(c.g * (1 + pct))),
      b: Math.min(255, Math.floor(c.b * (1 + pct))),
    };
  }

  // ── Meteor streaks (teardrop shape) ──
  const meteorCount = 500;
  const meteors = [];
  for (let i = 0; i < meteorCount; i++) {
    const angle = (Math.PI * 2 / meteorCount) * i + (Math.random() - 0.5) * 0.5;
    const speed = 200 + Math.random() * 550;
    const len = 80 + Math.random() * 250;
    const delay = 0.05 + Math.random() * 0.35;
    const thick = 2.5 + Math.random() * 4.5;
    const color = palette[Math.floor(Math.random() * palette.length)];
    const headColor = brighten(color, 0.25);
    meteors.push({
      angle, speed, len, delay, thick,
      color,
      headColor,
      glowColor: `rgba(${color.r},${color.g},${color.b},0.3)`,
      born: false,
      offscreen: false,
    });
  }

  // ── Sparkle particles ──
  const sparkCount = 120;
  const sparks = [];
  for (let i = 0; i < sparkCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 120 + Math.random() * 350;
    const c = palette[Math.floor(Math.random() * palette.length)];
    sparks.push({
      x: CX, y: CY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 1.5 + Math.random() * 4,
      alpha: 0.5 + Math.random() * 0.5,
      delay: Math.random() * 0.35,
      color: `rgb(${c.r},${c.g},${c.b})`,
      born: false,
    });
  }

  // ── Compute total duration upfront ──
  const maxDiag = Math.sqrt(canvas.width * canvas.width + canvas.height * canvas.height) / 2 + 100;
  const totalDuration = Math.min(5, Math.max(2.5, maxDiag / 200 + 0.5));

  // Ease-out cubic for smooth deceleration
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  // Init scale target
  if (scaleTarget) {
    scaleTarget.style.transform = 'scale(0)';
    scaleTarget.style.transformOrigin = 'center center';
    scaleTarget.style.transition = 'none';
  }

  function animate(now) {
    try {
    const elapsed = (now - startTime) / 1000;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // ── Update scale target ──
    if (scaleTarget) {
      const progress = Math.min(1, elapsed / totalDuration);
      const scale = easeOutCubic(progress);
      scaleTarget.style.transform = `scale(${scale})`;
    }

    // ── Phase 1: Center energy buildup (0 ~ 0.35s) ──
    if (elapsed < 0.45) {
      const t = Math.min(1, elapsed / 0.3);
      const r = t * 80;
      const alpha = t * 0.85;
      const grad = ctx.createRadialGradient(CX, CY, 0, CX, CY, r);
      grad.addColorStop(0, `rgba(140,120,80,${alpha})`);
      grad.addColorStop(0.4, `rgba(40,70,160,${alpha * 0.5})`);
      grad.addColorStop(0.7, `rgba(120,100,50,${alpha * 0.3})`);
      grad.addColorStop(1, 'rgba(40,70,160,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(CX, CY, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // ── Phase 2: Big center burst (0.2s ~ 0.8s) ──
    if (elapsed >= 0.2 && elapsed < 0.9) {
      const t = (elapsed - 0.2) / 0.7;
      const r = 20 + t * 350;
      const alpha = (1 - t) * 0.9;
      const grad = ctx.createRadialGradient(CX, CY, 0, CX, CY, r);
      grad.addColorStop(0, `rgba(200,190,170,${alpha})`);
      grad.addColorStop(0.2, `rgba(140,120,80,${alpha * 0.7})`);
      grad.addColorStop(0.5, `rgba(40,70,160,${alpha * 0.3})`);
      grad.addColorStop(1, 'rgba(40,70,160,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(CX, CY, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // ── Meteor streaks (teardrop shape) ──
    for (const m of meteors) {
      if (elapsed < m.delay) continue;
      if (!m.born) { m.born = true; m.birthTime = elapsed; }
      const dt = elapsed - m.birthTime;

      const dist = m.speed * dt;
      const headX = CX + Math.cos(m.angle) * dist;
      const headY = CY + Math.sin(m.angle) * dist;

      // Check if fully offscreen (head + tail length past all edges)
      const tailDist = Math.max(0, dist - m.len);
      const tailX = CX + Math.cos(m.angle) * tailDist;
      const tailY = CY + Math.sin(m.angle) * tailDist;
      const margin = 50;
      if (headX < -margin && tailX < -margin ||
          headX > canvas.width + margin && tailX > canvas.width + margin ||
          headY < -margin && tailY < -margin ||
          headY > canvas.height + margin && tailY > canvas.height + margin) {
        m.offscreen = true;
        continue;
      }
      if (m.offscreen) continue;

      const fadeIn = Math.min(1, dt / 0.06);
      const alpha = fadeIn;
      if (alpha < 0.01) continue;

      ctx.save();
      ctx.translate(headX, headY);
      ctx.rotate(m.angle);

      // Draw teardrop: round head + tapered tail
      const headR = m.thick;
      const tailLen = m.len * Math.min(1, dt * 3);
      const tailW = m.thick * 0.15;

      const hc = m.headColor;
      const mc = m.color;
      const grad = ctx.createLinearGradient(-tailLen, 0, headR, 0);
      grad.addColorStop(0, `rgba(${mc.r},${mc.g},${mc.b},0)`);
      grad.addColorStop(0.3, `rgba(${mc.r},${mc.g},${mc.b},${alpha * 0.25})`);
      grad.addColorStop(0.7, `rgba(${mc.r},${mc.g},${mc.b},${alpha * 0.65})`);
      grad.addColorStop(0.9, `rgba(${mc.r},${mc.g},${mc.b},${alpha * 0.9})`);
      grad.addColorStop(1, `rgba(${hc.r},${hc.g},${hc.b},${alpha * 0.9})`);

      ctx.fillStyle = grad;
      ctx.shadowColor = m.glowColor;
      ctx.shadowBlur = headR * 5;

      ctx.beginPath();
      // Head circle
      ctx.arc(0, 0, headR, -Math.PI / 2, Math.PI / 2);
      // Taper to tail
      ctx.quadraticCurveTo(-tailLen * 0.3, tailW, -tailLen, 0);
      ctx.quadraticCurveTo(-tailLen * 0.3, -tailW, 0, -headR);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }

    // ── Sparkle particles ──
    for (const s of sparks) {
      if (elapsed < s.delay) continue;
      if (!s.born) { s.born = true; s.birthTime = elapsed; }
      const dt = elapsed - s.birthTime;
      if (dt > 1.2) continue;

      const drag = 0.96;
      s.vx *= drag; s.vy *= drag;
      s.x += s.vx * 0.016;
      s.y += s.vy * 0.016;

      const fadeOut = dt > 0.6 ? 1 - (dt - 0.6) / 0.6 : 1;
      const a = s.alpha * fadeOut;
      if (a < 0.01) continue;

      ctx.save();
      ctx.globalAlpha = a;
      ctx.shadowColor = s.color;
      ctx.shadowBlur = s.size * 3;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ── Check if animation is done ──
    const bornMeteors = meteors.filter(m => m.born);
    const allDone = bornMeteors.length > 0 && bornMeteors.every(m => m.offscreen);
    if (elapsed < totalDuration && !allDone) {
      try {
      requestAnimationFrame(animate);
      } catch(e) {
        // rAF error — bail out gracefully
        console.warn('[SAO] rAF error, finishing animation:', e.message);
        canvas.remove();
        if (scaleTarget) { scaleTarget.style.transform = ''; scaleTarget.style.transformOrigin = ''; scaleTarget.style.transition = ''; }
        if (onComplete) onComplete();
      }
    } else {
      canvas.remove();
      // Clean up scale target inline styles
      if (scaleTarget) {
        scaleTarget.style.transform = '';
        scaleTarget.style.transformOrigin = '';
        scaleTarget.style.transition = '';
      }
      if (onComplete) onComplete();
    }
    } catch(e) {
      // Rendering error — clean up gracefully
      console.warn('[SAO] animate error, finishing animation:', e.message);
      canvas.remove();
      if (scaleTarget) { scaleTarget.style.transform = ''; scaleTarget.style.transformOrigin = ''; scaleTarget.style.transition = ''; }
      if (onComplete) onComplete();
    }
  }

  requestAnimationFrame(animate);
}
