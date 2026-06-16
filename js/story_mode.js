// ============================
// STORY MODE SELECTOR
// ============================

import { GameEngine } from './game_engine.js';
import { UIManager } from './ui_manager.js';

export const StoryMode = {
  modes: [],
  current: 'default',

  async init() {
    try {
      const resp = await fetch('/story-modes');
      const data = await resp.json();
      if (data.ok && data.modes) {
        this.modes = data.modes;
        this._render();
      }
    } catch(e) {
      console.warn('Story modes fetch failed, using defaults');
      this.modes = [
        {id:'default', name:'标准模式', desc:'平衡剧情与探索'},
        {id:'survival', name:'硬核生存', desc:'资源稀缺，步步危机'},
        {id:'casual', name:'轻松日常', desc:'轻松幽默，生活气息'},
        {id:'mystery', name:'悬疑推理', desc:'线索推理，层层剥开'},
      ];
      this._render();
    }
    // Click outside to close dropdown
    document.addEventListener('click', (e) => {
      const dd = document.getElementById('style-dropdown');
      if (dd && !dd.contains(e.target)) {
        this._closeDropdown();
      }
    });
  },

  _render() {
    const menu = document.getElementById('style-dropdown-menu');
    if (!menu) return;
    menu.innerHTML = this.modes.map(m => {
      const active = m.id === this.current ? ' active' : '';
      return `<button class="style-mode-option${active}" data-mode="${m.id}" title="${m.desc}">
        ${m.name}<span class="mode-desc">${m.desc}</span>
      </button>`;
    }).join('');
    menu.querySelectorAll('.style-mode-option').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.select(btn.dataset.mode);
      });
    });
  },

  toggleDropdown() {
    const menu = document.getElementById('style-dropdown-menu');
    if (!menu) return;
    menu.classList.toggle('open');
  },

  _closeDropdown() {
    const menu = document.getElementById('style-dropdown-menu');
    if (menu) menu.classList.remove('open');
  },

  select(modeId) {
    this.current = modeId;
    if (GameEngine && GameEngine.state) GameEngine.state.modeId = modeId;
    this._render();
    this._closeDropdown();
    UIManager.toast(`模式切换：${this.modes.find(m=>m.id===modeId)?.name||modeId}`, 'success');
  }
};
