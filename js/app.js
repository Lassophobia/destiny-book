// Entry point - imports all modules in initialization order
import { API } from './api.js';
import { UIManager } from './ui_manager.js';
import { stateEvents } from './state.js';
import { ContentGenerator } from './content_generator.js';
import { APIConfig } from './api_config.js';
import { StoryMode } from './story_mode.js';
import { SettingsPanel } from './settings_panel.js';
import { GameEngine } from './game_engine.js';
import { SetupWizard } from './setup_wizard.js';
import { FilmImport } from './film_import.js';
import { SaveManager } from './save_manager.js';
import { WelcomePage } from './welcome.js';
import { BackgroundParticles } from './particles.js';
import DestinyPanel from './destiny_panel.js';

// ── Backward compat: expose all modules to window for HTML onclick handlers ──
window.API = API;
window.UIManager = UIManager;
window.ContentGenerator = ContentGenerator;
window.APIConfig = APIConfig;
window.StoryMode = StoryMode;
window.SettingsPanel = SettingsPanel;
window.GameEngine = GameEngine;
window.SetupWizard = SetupWizard;
window.FilmImport = FilmImport;
window.SaveManager = SaveManager;
window.stateEvents = stateEvents;
window.WelcomePage = WelcomePage;
window.BackgroundParticles = BackgroundParticles;
window.DestinyPanel = DestinyPanel;

// ── Initialize welcome page (must be first) ──
try { WelcomePage.init(); } catch(e) { console.error('[init] WelcomePage.init error:', e); }

// ── Initialize Destiny Panel ──
try { DestinyPanel.init(); } catch(e) { console.error('[init] DestinyPanel.init error:', e); }

// ── Auto-refresh UI when game state changes ──
stateEvents.on('changed', () => {
  try { UIManager.updateAllStatus(); } catch {}
});
