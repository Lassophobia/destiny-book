// ============================
// WELCOME PAGE
// ============================

import { saoExplosion } from './sao_explosion.js';

export const WelcomePage = {
  _leaving: false,
  _nebulaRAF: null,
  _goldRAF: null,

  init() {
    // Always show welcome page on startup
    const overlay = document.getElementById('welcome-overlay');
    if (!overlay) return;

    // Pause main program background particles while welcome is showing
    this._pauseMainBackground();

    // Initialize welcome canvases
    this._initNebula();
    this._initGold();
    this._bindEvents();
  },

  _skip() {
    const overlay = document.getElementById('welcome-overlay');
    if (overlay) overlay.classList.add('hidden');
    // Show main app content — background particles auto-start via particles.js
    this._showApp();
  },

  _showApp() {
    // Only hide welcome overlay — do NOT reveal #main/#topbar yet
    // They stay hidden until the game officially starts (GameEngine.startGame / SaveManager.load)
    const overlay = document.getElementById('welcome-overlay');
    if (overlay) overlay.classList.add('hidden');
  },

  _pauseMainBackground() {
    // Stop main program's nebula animation to avoid double rendering
    if (window.BackgroundParticles && window.BackgroundParticles.stop) {
      window.BackgroundParticles.stop();
    }
  },

  _resumeMainBackground() {
    // Start main program's nebula animation
    if (window.BackgroundParticles && window.BackgroundParticles.start) {
      window.BackgroundParticles.start();
    }
  },

  proceed() {
    if (this._leaving) return;
    this._leaving = true;

    const container = document.getElementById('welcome-container');
    const bookVisual = document.getElementById('welcome-book-visual');
    const overlay = document.getElementById('welcome-overlay');

    // Stop breathing/float animations
    if (bookVisual) {
      bookVisual.style.animation = 'none';
      bookVisual.style.opacity = '1';
    }
    if (container) container.style.animation = 'none';

    // Quick fade welcome content
    if (container) container.style.transition = 'opacity 0.25s';
    if (container) container.style.opacity = '0';
    if (bookVisual) { bookVisual.style.transition = 'opacity 0.2s'; bookVisual.style.opacity = '0'; }

    // Dim canvases
    const canvases = overlay ? overlay.querySelectorAll('canvas') : [];
    canvases.forEach(c => { c.style.transition = 'opacity 0.3s'; c.style.opacity = '0.1'; });

    // Safety: force-reset _leaving after 8s even if animation never calls onComplete
    const safetyReset = setTimeout(() => {
      if (this._leaving) {
        console.warn('[Welcome] Animation safety reset triggered — _leaving forced to false');
        this._leaving = false;
        const apiOverlay = document.getElementById('api-config-overlay');
        if (apiOverlay) apiOverlay.classList.remove('hidden');
      }
    }, 8000);

    // Launch SAO explosion canvas animation
    setTimeout(() => {
      try {
      // Hide welcome overlay before SAO animation so API interface is visible behind transparent canvas
      if (this._nebulaRAF) cancelAnimationFrame(this._nebulaRAF);
      if (this._goldRAF) cancelAnimationFrame(this._goldRAF);
      if (overlay) overlay.classList.add('hidden');

      // Start main background particles NOW so nebula is visible during meteor animation
      this._resumeMainBackground();

      // Show API config overlay (saoExplosion will handle scale animation)
      const apiOverlay = document.getElementById('api-config-overlay');
      if (apiOverlay) apiOverlay.classList.remove('hidden');

      saoExplosion({
        scaleTarget: apiOverlay,
        onComplete: () => {
          clearTimeout(safetyReset);
          this._leaving = false;
        },
      });
      } catch(e) {
        console.error('[Welcome.proceed] ERROR:', e);
        clearTimeout(safetyReset);
        // Fallback: ensure API config shows even if animation fails
        const apiOverlay = document.getElementById('api-config-overlay');
        if (apiOverlay) apiOverlay.classList.remove('hidden');
        this._leaving = false;
      }
    }, 180);
  },

  _bindEvents() {
    // CTA button only
    const ctaBtn = document.getElementById('welcome-cta-btn');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._createRipple(e.clientX, e.clientY);
        this.proceed();
      });
    }
  },

  _createRipple(x, y) {
    const ripple = document.createElement('div');
    ripple.className = 'welcome-ripple';
    ripple.style.left = (x - 150) + 'px';
    ripple.style.top = (y - 150) + 'px';
    document.body.appendChild(ripple);
    setTimeout(() => ripple.remove(), 800);
  },

  // ── Nebula Canvas ──
  _initNebula() {
    const canvas = document.getElementById('welcome-nebula');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    let W, H, CX, CY;
    let nebulaParticles = [];
    let stars = [];
    let time = 0;
    const self = this;

    function resize() {
      W = canvas.width = window.innerWidth;
      H = canvas.height = window.innerHeight;
      CX = W / 2; CY = H / 2;
      initNebula();
      initStars();
    }

    function nebulaColor(t, arm) {
      let r, g, b;
      if (t < 0.15) { r = 255; g = 240; b = 220; }
      else if (t < 0.3) { const p = (t - 0.15) / 0.15; r = 255; g = 180 - p * 60; b = 200 - p * 40; }
      else if (t < 0.5) { const p = (t - 0.3) / 0.2; r = 255 - p * 80; g = 120 - p * 80; b = 160 - p * 60; }
      else if (t < 0.7) { const p = (t - 0.5) / 0.2; r = 175 - p * 120; g = 40 + p * 20; b = 100 + p * 80; }
      else { const p = (t - 0.7) / 0.3; r = 55 - p * 35; g = 60 + p * 60; b = 180 + p * 40; }
      if (arm === 0) { r = Math.min(255, r + 30); g = Math.min(255, g + 10); }
      else if (arm === 1) { r = Math.min(255, r + 20); b = Math.min(255, b + 30); }
      else { g = Math.min(255, g + 20); b = Math.min(255, b + 20); }
      return { r: Math.floor(r), g: Math.floor(g), b: Math.floor(b) };
    }

    function initNebula() {
      nebulaParticles = [];
      const arms = 4, ppa = 500;
      const maxR = Math.max(W, H) * 0.75;
      for (let arm = 0; arm < arms; arm++) {
        for (let i = 0; i < ppa; i++) {
          const t = i / ppa;
          const spiralAngle = (arm / arms) * Math.PI * 2 + t * 2.5 * Math.PI * 2;
          const radius = t * maxR + (Math.random() - 0.5) * maxR * 0.15;
          const color = nebulaColor(t, arm);
          const size = (1 - t * 0.7) * (6 + Math.random() * 14);
          const opacity = (0.4 - t * 0.2) * (0.3 + Math.random() * 0.5);
          nebulaParticles.push({
            radius, angle: spiralAngle, arm, t,
            tiltX: Math.cos(spiralAngle * 0.3) * radius * 0.04,
            tiltY: Math.sin(spiralAngle * 0.5) * radius * 0.06,
            size, color, opacity,
            phase: Math.random() * Math.PI * 2,
            driftSpeed: 0.0002 + Math.random() * 0.0004,
          });
        }
      }
    }

    function initStars() {
      stars = [];
      for (let i = 0; i < 250; i++) {
        stars.push({
          angle: Math.random() * Math.PI * 2,
          dist: Math.random() * Math.max(W, H) * 0.7,
          size: 0.3 + Math.random() * 1.5,
          brightness: 0.2 + Math.random() * 0.6,
          twinkleSpeed: 0.5 + Math.random() * 3,
          twinklePhase: Math.random() * Math.PI * 2,
        });
      }
    }

    function drawNebula(rot) {
      for (const p of nebulaParticles) {
        const a = p.angle + rot * (0.15 + p.t * 0.1);
        const x = CX + Math.cos(a) * p.radius + p.tiltX;
        const y = CY + Math.sin(a) * p.radius * 0.65 + p.tiltY;
        const breathe = Math.sin(time * p.driftSpeed * 60 + p.phase) * 0.12;
        const alpha = Math.max(0, p.opacity + breathe);
        const g = ctx.createRadialGradient(x, y, 0, x, y, p.size);
        const c = p.color;
        g.addColorStop(0, `rgba(${c.r},${c.g},${c.b},${alpha})`);
        g.addColorStop(0.4, `rgba(${c.r},${c.g},${c.b},${alpha * 0.35})`);
        g.addColorStop(1, `rgba(${c.r},${c.g},${c.b},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, p.size, 0, Math.PI * 2); ctx.fill();
      }
    }

    function drawStars(rot) {
      for (const s of stars) {
        const a = s.angle + rot * 0.05;
        const x = CX + Math.cos(a) * s.dist;
        const y = CY + Math.sin(a) * s.dist * 0.7;
        const tw = Math.sin(time * s.twinkleSpeed + s.twinklePhase) * 0.5 + 0.5;
        const alpha = s.brightness * (0.3 + tw * 0.7);
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.beginPath(); ctx.arc(x, y, s.size, 0, Math.PI * 2); ctx.fill();
      }
    }

    function drawCore() {
      const pulse = 1 + Math.sin(time * 0.8) * 0.06;
      const layers = [
        { r: 100, color: '255,240,220', a: 0.06 },
        { r: 60, color: '255,220,200', a: 0.08 },
        { r: 30, color: '255,250,240', a: 0.12 },
      ];
      for (const l of layers) {
        const g = ctx.createRadialGradient(CX, CY, 0, CX, CY, l.r * pulse);
        g.addColorStop(0, `rgba(${l.color},${l.a})`);
        g.addColorStop(0.5, `rgba(${l.color},${l.a * 0.3})`);
        g.addColorStop(1, `rgba(${l.color},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(CX, CY, l.r * pulse, 0, Math.PI * 2); ctx.fill();
      }
    }

    function animate() {
      time += 0.016;
      ctx.clearRect(0, 0, W, H);
      const rot = time * -0.22;
      ctx.globalCompositeOperation = 'screen';
      drawNebula(rot); drawCore();
      ctx.globalCompositeOperation = 'source-over';
      drawStars(rot);
      self._nebulaRAF = requestAnimationFrame(animate);
    }

    resize();
    window.addEventListener('resize', resize);
    animate();
  },

  // ── Gold Particles Canvas ──
  _initGold() {
    const canvas = document.getElementById('welcome-gold');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let goldParticles = [];
    let time = 0;
    const self = this;

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      initGold();
    }

    function initGold() {
      goldParticles = [];
      for (let i = 0; i < 15; i++) {
        goldParticles.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          size: 1.5 + Math.random() * 3,
          speedX: (Math.random() - 0.5) * 0.3,
          speedY: -0.2 - Math.random() * 0.4,
          opacity: 0.15 + Math.random() * 0.35,
          phase: Math.random() * Math.PI * 2,
          driftSpeed: 0.3 + Math.random() * 0.8,
        });
      }
    }

    function animate() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of goldParticles) {
        p.x += p.speedX + Math.sin(time * p.driftSpeed + p.phase) * 0.2;
        p.y += p.speedY;
        if (p.y < -10) { p.y = canvas.height + 10; p.x = Math.random() * canvas.width; }
        if (p.x < -10) p.x = canvas.width + 10;
        if (p.x > canvas.width + 10) p.x = -10;
        const twinkle = 0.6 + Math.sin(time * 2 + p.phase) * 0.4;
        const alpha = p.opacity * twinkle;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3);
        g.addColorStop(0, `rgba(201,160,80,${alpha})`);
        g.addColorStop(0.3, `rgba(232,201,122,${alpha * 0.5})`);
        g.addColorStop(1, `rgba(201,160,80,0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 3, 0, Math.PI * 2); ctx.fill();
      }
      time += 0.016;
      self._goldRAF = requestAnimationFrame(animate);
    }

    resize();
    window.addEventListener('resize', resize);
    animate();
  }
};
