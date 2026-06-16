// ============================
// Minimal publish/subscribe for state management
// ============================
// Usage:
//   import { createEmitter } from './state.js';
//   const events = createEmitter();
//   events.on('player:hp:changed', (val) => updateUI(val));
//   events.emit('player:hp:changed', 50);
export function createEmitter() {
  const listeners = {};

  return {
    on(event, fn) {
      (listeners[event] = listeners[event] || []).push(fn);
      return () => this.off(event, fn);  // returns unsubscribe function
    },
    off(event, fn) {
      const ls = listeners[event];
      if (ls) {
        const i = ls.indexOf(fn);
        if (i !== -1) ls.splice(i, 1);
      }
    },
    emit(event, ...args) {
      (listeners[event] || []).forEach(fn => fn(...args));
    },
  };
}

// Shared instance used by GameEngine for state change notifications
export const stateEvents = createEmitter();
