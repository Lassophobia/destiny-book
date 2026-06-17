// ============================
// SAVE MANAGER
// ============================

import { GameEngine } from './game_engine.js';
import { UIManager } from './ui_manager.js';
import { SettingsPanel } from './settings_panel.js';
import { APIConfig } from './api_config.js';
import { ContentGenerator } from './content_generator.js';
import { StoryMode } from './story_mode.js';
import { StateManager } from './state_manager_sm.js';

export const SaveManager = {
  showSave() {
    if (!GameEngine.state.gameStarted) { UIManager.toast('请先开始游戏', 'warning'); return; }
    const container=document.getElementById('save-slots'); container.innerHTML='';
    for(let i=0;i<5;i++){ const key=`if-save-${i}`; const raw=localStorage.getItem(key); const info=raw?JSON.parse(raw):null;
      const div=document.createElement('div'); div.className='save-slot';
      div.innerHTML=`<div><div style="color:var(--text);">存档槽 ${i+1}</div><div class="slot-info">${info?`${info.playerName} · 第${info.chapter}章第${info.scene}节 · ${info.time}`:'空'}</div></div><div class="slot-actions"><button class="btn primary" onclick="SaveManager.save(${i})">保存</button>${info?`<button class="btn danger" onclick="SaveManager.confirmDelete(${i},'save')" style="margin-left:6px;">删除</button>`:''}</div>`;
      container.appendChild(div);
    } document.getElementById('save-modal').classList.remove('hidden');
  },
  showLoad() {
    const container=document.getElementById('load-slots'); container.innerHTML='';
    for(let i=0;i<5;i++){ const key=`if-save-${i}`; const raw=localStorage.getItem(key); const info=raw?JSON.parse(raw):null;
      const div=document.createElement('div'); div.className='save-slot';
      div.innerHTML=`<div><div style="color:var(--text);">存档槽 ${i+1}</div><div class="slot-info">${info?`${info.playerName} · 第${info.chapter}章第${info.scene}节 · ${info.time}`:'空'}</div></div><div class="slot-actions">${info?`<button class="btn" onclick="SaveManager.load(${i})">读取</button><button class="btn danger" onclick="SaveManager.confirmDelete(${i},'load')">删除</button>`:''}</div>`;
      container.appendChild(div);
    } document.getElementById('load-modal').classList.remove('hidden');
  },
  save(slot) {
    const gs=GameEngine.state;

    // Serialize StateManager memory/items/relations
    const stateManagerData = StateManager.serialize();

    const data={
      state:JSON.parse(JSON.stringify(gs)),
      stateManager: stateManagerData,  // Add StateManager data
      playerName:gs.player.name,
      chapter:gs.chapter,
      scene:gs.scene,
      time:new Date().toLocaleString('zh-CN')
    };
    localStorage.setItem(`if-save-${slot}`,JSON.stringify(data));
    UIManager.hideModal('save-modal');
    UIManager.toast(`已保存到存档槽 ${slot+1}`,'success');
  },
  quickSave() {
    // Auto-save to slot 0 silently (used before critical choices)
    const gs=GameEngine.state;

    // Serialize StateManager memory/items/relations
    const stateManagerData = StateManager.serialize();

    const data={
      state:JSON.parse(JSON.stringify(gs)),
      stateManager: stateManagerData,  // Add StateManager data
      playerName:gs.player.name,
      chapter:gs.chapter,
      scene:gs.scene,
      time:new Date().toLocaleString('zh-CN')
    };
    localStorage.setItem('if-save-0',JSON.stringify(data));
  },
  load(slot) {
    const raw=localStorage.getItem(`if-save-${slot}`); if(!raw){ UIManager.toast('存档为空','error'); return; }
    const data=JSON.parse(raw); GameEngine.state=data.state; GameEngine.state.gameStarted=true;

    // Restore StateManager memory/items/relations
    if (data.stateManager) {
      StateManager.deserialize(data.stateManager);
    } else {
      // Legacy save without StateManager - re-initialize
      StateManager.init(GameEngine.state);

      // Sync existing player relations to character graph
      const gs = GameEngine.state;
      if (gs.player && gs.player.relations) {
        StateManager.characterGraph.syncFromPlayerRelations(
          gs.player.relations,
          gs.player.relationsMeta
        );
      }
    }

    document.getElementById('setup-overlay').classList.add('hidden');
    // Reveal main game UI (hidden during welcome + API config + setup)
    document.querySelectorAll('.app-hidden').forEach(el => el.classList.remove('app-hidden'));
    document.getElementById('choice-bar').style.display='none';
    document.getElementById('story-header').style.display='flex';
    document.getElementById('chapter-label').textContent=`第${data.state.chapter}章`;
    document.getElementById('scene-label').textContent=`第${data.state.scene}节`;
    document.getElementById('topbar-subtitle').textContent=`· ${data.state.currentLocation || data.state.player.name + '的冒险'}`;
    const storyDiv=document.getElementById('story-content'); storyDiv.innerHTML='';
    data.state.storyLog.forEach(log=>{ const div=document.createElement('div'); if(log.type==='narrative') div.innerHTML=log.content; else if(log.type==='ai-content') div.innerHTML=`<p style="color:var(--accent);font-size:12px;">AI剧情 —</p>${log.content}`; storyDiv.appendChild(div); });
    UIManager.updateAllStatus(); UIManager.hideModal('load-modal'); UIManager.toast('存档读取成功','success');
    // Restore choices from save point
    const savedChoices = data.state.currentChoices;
    const savedPrompt = data.state.choicePrompt;
    const restoreFn = () => {
      const sep = document.createElement('div');
      sep.className = 'fade-in';
      sep.innerHTML = '<hr class="separator"><p class="system">📖 存档已读取 — 继续你的冒险</p>';
      storyDiv.appendChild(sep);
      if (savedChoices && savedChoices.length >= 3 && savedChoices.every(c => c.text && c.text.trim().length >= 3)) {
        GameEngine._presentChoices(savedPrompt || '继续你的冒险', savedChoices);
      } else {
        GameEngine._showAPIError('存档选项不完整，正在重新请求AI生成…',
          () => { GameEngine._fetchStory('继续冒险', false); });
      }
    };
    // Wait for DOM to be ready before presenting choices
    if (document.readyState === 'complete') {
      setTimeout(restoreFn, 300);
    } else {
      window.addEventListener('load', () => setTimeout(restoreFn, 300));
    }
  },
  deleteSlot(slot) {
    if(!confirm(`确定删除存档槽 ${slot+1}？此操作不可恢复。`)) return;
    localStorage.removeItem(`if-save-${slot}`); this.showLoad(); UIManager.toast('存档已删除','warning');
  },
  confirmDelete(slot, from) {
    const key = `if-save-${slot}`;
    const raw = localStorage.getItem(key);
    if (!raw) { UIManager.toast('存档为空', 'error'); return; }
    let info;
    try { info = JSON.parse(raw); } catch(e) {}
    const desc = info ? `${info.playerName} · 第${info.chapter}章第${info.scene}节 · ${info.time}` : `存档槽 ${slot+1}`;
    document.getElementById('confirm-delete-text').textContent = `确定删除存档「${desc}」吗？`;
    document.getElementById('confirm-delete-overlay').classList.remove('hidden');
    document.getElementById('confirm-delete-yes').onclick = () => {
      this._doDelete(slot, from);
    };
    document.getElementById('confirm-delete-cancel').onclick = () => {
      document.getElementById('confirm-delete-overlay').classList.add('hidden');
    };
  },
  _doDelete(slot, from) {
    localStorage.removeItem(`if-save-${slot}`);
    document.getElementById('confirm-delete-overlay').classList.add('hidden');
    // Refresh the current modal
    if (from === 'save') { this.showSave(); }
    else { this.showLoad(); }
    UIManager.toast('存档已删除', 'warning');
    APIConfig._checkForSaveBanner();
  }
};

// ============================
// EVENT HANDLERS
// ============================
document.addEventListener('DOMContentLoaded',()=>{
  // ====== Server auto-management ======
  async function initServer() {
    // Served from same origin - always ready
    ContentGenerator.serverReady = true;
    document.getElementById('server-status').className = 'server-on';
  }

  // Shutdown server on page close
  window.addEventListener('beforeunload', () => {
    fetch('/shutdown', { method: 'POST', keepalive: true }).catch(()=>{});
  });
  // Heartbeat: tell server this page is still open (every 10s)
  setInterval(() => {
    fetch('/heartbeat', { method: 'POST' }).catch(()=>{});
  }, 10000);

  initServer();
  APIConfig.init();
  StoryMode.init();
  SettingsPanel.init();
  UIManager.restoreCollapse();

  // Restore font size
  const savedFont = localStorage.getItem('if-font-size');
  if (savedFont) document.getElementById('story-content').style.fontSize = savedFont + 'px';

  // Genre buttons
  document.querySelectorAll('.genre-btn').forEach(btn => {
    btn.addEventListener('click', () => SetupWizard.selectGenre(btn.dataset.genre));
  });
  document.getElementById('w-genre-custom').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') SetupWizard.applyCustomGenre();
  });

  document.getElementById('custom-input').addEventListener('keydown',(e)=>{ if(e.key==='Enter') GameEngine.handleCustomChoice(); });
  document.addEventListener('keydown',(e)=>{
    if(e.key==='Escape') {
      document.querySelectorAll('.modal-overlay:not(.hidden), .ai-overlay:not(.hidden)').forEach(m=>m.classList.add('hidden'));
    }
    if(GameEngine.state.waitingForChoice && e.key>='1' && e.key<='9'){
      const idx=parseInt(e.key)-1;
      if(idx < GameEngine.state.currentChoices.length) GameEngine._handleChoice(idx);
    }
  });
});