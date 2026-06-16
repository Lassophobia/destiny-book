// ============================
// MAIN PROGRAM BACKGROUND
// Nebula galaxy + Gold particles
// Same parameters as welcome.js — UI readability is handled by panel backdrop-filter
// ============================

export const BackgroundParticles = {
  _nebulaRAF: null,
  _goldRAF: null,
  _running: false,
  _nebulaCtx: null,
  _goldCtx: null,
  _nebulaCanvas: null,
  _goldCanvas: null,
  _W: 0, _H: 0, _CX: 0, _CY: 0,
  _nebulaParticles: [],
  _stars: [],
  _goldParticles: [],
  _time: 0,

  init() {
    this._nebulaCanvas = document.getElementById('particle-canvas');
    this._goldCanvas = document.getElementById('gold-canvas');
    if (!this._nebulaCanvas || !this._goldCanvas) return;

    this._nebulaCtx = this._nebulaCanvas.getContext('2d');
    this._goldCtx = this._goldCanvas.getContext('2d');

    // If welcome page is showing, don't start yet
    const welcomeOverlay = document.getElementById('welcome-overlay');
    if (welcomeOverlay && !welcomeOverlay.classList.contains('hidden')) {
      return;
    }

    this.start();
  },

  start() {
    if (this._running) return;
    this._running = true;
    this._resize();
    this._animateNebula();
    this._animateGold();
    window.addEventListener('resize', this._resizeHandler);
  },

  stop() {
    this._running = false;
    if (this._nebulaRAF) cancelAnimationFrame(this._nebulaRAF);
    if (this._goldRAF) cancelAnimationFrame(this._goldRAF);
    this._nebulaRAF = null;
    this._goldRAF = null;
    window.removeEventListener('resize', this._resizeHandler);
  },

  _resizeHandler: null, // set at bottom

  _resize() {
    this._W = this._nebulaCanvas.width = this._goldCanvas.width = window.innerWidth;
    this._H = this._nebulaCanvas.height = this._goldCanvas.height = window.innerHeight;
    this._CX = this._W / 2;
    this._CY = this._H / 2;
    this._initNebulaData();
    this._initStarsData();
    this._initGoldData();
  },

  // ── Nebula color palette (identical to welcome.js) ──
  _nebulaColor(t, arm) {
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
  },

  _initNebulaData() {
    this._nebulaParticles = [];
    const arms = 4, ppa = 500; // same as welcome
    const maxR = Math.max(this._W, this._H) * 0.75;
    for (let arm = 0; arm < arms; arm++) {
      for (let i = 0; i < ppa; i++) {
        const t = i / ppa;
        const spiralAngle = (arm / arms) * Math.PI * 2 + t * 2.5 * Math.PI * 2;
        const radius = t * maxR + (Math.random() - 0.5) * maxR * 0.15;
        const color = this._nebulaColor(t, arm);
        const size = (1 - t * 0.7) * (6 + Math.random() * 14); // same as welcome
        const opacity = (0.4 - t * 0.2) * (0.3 + Math.random() * 0.5); // full opacity, no reduction
        this._nebulaParticles.push({
          radius, angle: spiralAngle, arm, t,
          tiltX: Math.cos(spiralAngle * 0.3) * radius * 0.04,
          tiltY: Math.sin(spiralAngle * 0.5) * radius * 0.06,
          size, color, opacity,
          phase: Math.random() * Math.PI * 2,
          driftSpeed: 0.0002 + Math.random() * 0.0004,
        });
      }
    }
  },

  _initStarsData() {
    this._stars = [];
    for (let i = 0; i < 250; i++) { // same as welcome
      this._stars.push({
        angle: Math.random() * Math.PI * 2,
        dist: Math.random() * Math.max(this._W, this._H) * 0.7,
        size: 0.3 + Math.random() * 1.5, // same as welcome
        brightness: 0.2 + Math.random() * 0.6, // full brightness, no reduction
        twinkleSpeed: 0.5 + Math.random() * 3,
        twinklePhase: Math.random() * Math.PI * 2,
      });
    }
  },

  _initGoldData() {
    this._goldParticles = [];
    for (let i = 0; i < 15; i++) { // same as welcome
      this._goldParticles.push({
        x: Math.random() * this._W,
        y: Math.random() * this._H,
        size: 1.5 + Math.random() * 3, // same as welcome
        speedX: (Math.random() - 0.5) * 0.3, // same as welcome
        speedY: -0.2 - Math.random() * 0.4, // same as welcome
        opacity: 0.15 + Math.random() * 0.35, // full opacity, no reduction
        phase: Math.random() * Math.PI * 2,
        driftSpeed: 0.3 + Math.random() * 0.8,
      });
    }
  },

  // ── Nebula drawing (identical to welcome.js) ──
  _drawNebula(rot) {
    const ctx = this._nebulaCtx;
    const CX = this._CX, CY = this._CY;
    for (const p of this._nebulaParticles) {
      const a = p.angle + rot * (0.15 + p.t * 0.1);
      const x = CX + Math.cos(a) * p.radius + p.tiltX;
      const y = CY + Math.sin(a) * p.radius * 0.65 + p.tiltY;
      const breathe = Math.sin(this._time * p.driftSpeed * 60 + p.phase) * 0.12;
      const alpha = Math.max(0, p.opacity + breathe);
      const g = ctx.createRadialGradient(x, y, 0, x, y, p.size);
      const c = p.color;
      g.addColorStop(0, `rgba(${c.r},${c.g},${c.b},${alpha})`);
      g.addColorStop(0.4, `rgba(${c.r},${c.g},${c.b},${alpha * 0.35})`);
      g.addColorStop(1, `rgba(${c.r},${c.g},${c.b},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, p.size, 0, Math.PI * 2); ctx.fill();
    }
  },

  _drawStars(rot) {
    const ctx = this._nebulaCtx;
    const CX = this._CX, CY = this._CY;
    for (const s of this._stars) {
      const a = s.angle + rot * 0.05;
      const x = CX + Math.cos(a) * s.dist;
      const y = CY + Math.sin(a) * s.dist * 0.7;
      const tw = Math.sin(this._time * s.twinkleSpeed + s.twinklePhase) * 0.5 + 0.5;
      const alpha = s.brightness * (0.3 + tw * 0.7);
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.beginPath(); ctx.arc(x, y, s.size, 0, Math.PI * 2); ctx.fill();
    }
  },

  _drawCore() {
    const ctx = this._nebulaCtx;
    const CX = this._CX, CY = this._CY;
    const pulse = 1 + Math.sin(this._time * 0.8) * 0.06;
    // Same as welcome — full brightness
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
  },

  _animateNebula() {
    if (!this._running) return;
    this._time += 0.016;
    const ctx = this._nebulaCtx;
    ctx.clearRect(0, 0, this._W, this._H);
    const rot = this._time * -0.22;
    ctx.globalCompositeOperation = 'screen';
    this._drawNebula(rot);
    this._drawCore();
    ctx.globalCompositeOperation = 'source-over';
    this._drawStars(rot);
    this._nebulaRAF = requestAnimationFrame(() => this._animateNebula());
  },

  // ── Gold particles (identical to welcome.js) ──
  _animateGold() {
    if (!this._running) return;
    const ctx = this._goldCtx;
    const W = this._W, H = this._H;
    ctx.clearRect(0, 0, W, H);
    for (const p of this._goldParticles) {
      p.x += p.speedX + Math.sin(this._time * p.driftSpeed + p.phase) * 0.2;
      p.y += p.speedY;
      if (p.y < -10) { p.y = H + 10; p.x = Math.random() * W; }
      if (p.x < -10) p.x = W + 10;
      if (p.x > W + 10) p.x = -10;
      const twinkle = 0.6 + Math.sin(this._time * 2 + p.phase) * 0.4;
      const alpha = p.opacity * twinkle;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3);
      g.addColorStop(0, `rgba(201,160,80,${alpha})`);
      g.addColorStop(0.3, `rgba(232,201,122,${alpha * 0.5})`);
      g.addColorStop(1, `rgba(201,160,80,0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 3, 0, Math.PI * 2); ctx.fill();
    }
    this._goldRAF = requestAnimationFrame(() => this._animateGold());
  },
};

// Bind resize handler
BackgroundParticles._resizeHandler = () => BackgroundParticles._resize();

// Auto-initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => BackgroundParticles.init());
} else {
  BackgroundParticles.init();
}
