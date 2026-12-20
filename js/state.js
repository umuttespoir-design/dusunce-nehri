/**
 * Düşünce Nehri — Basit gözlemlenebilir durum deposu
 */

import { TIME_DOMAIN } from './config.js';

const initialState = {
  theme: 'light',
  activeEra: 'all',
  selectedThinkerId: null,
  hoveredThinkerId: null,
  arrowMode: 'bridges', // 'all' | 'bridges' | 'none'
  cursorYear: null,
  activeIdea: null,
  activeSchools: [],
  collapsedLanes: [],
  visibleDomain: [...TIME_DOMAIN],
  thinkerHistory: []
};

class Store {
  constructor(defaults) {
    this.state = { ...defaults };
    this.listeners = new Set();
  }

  getState() {
    return this.state;
  }

  setState(patch) {
    const prev = this.state;
    this.state = { ...prev, ...patch };
    for (const listener of this.listeners) {
      listener(this.state, prev);
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const store = new Store(initialState);
