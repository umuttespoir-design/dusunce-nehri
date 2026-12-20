/**
 * Düşünce Nehri — Uygulama giriş noktası ve bileşen orkestrasyonu
 */

import {
  ERAS,
  IDEAS,
  LANES,
  SCHOOLS,
  TIME_DOMAIN,
  detectEraForDomain,
  formatYear,
  escapeHtml
} from './config.js';
import { store } from './state.js';
import {
  loadThinkers,
  loadInfluences,
  loadEvents,
  getContemporaries,
  getNearbyEvents
} from './data.js';
import { Timeline } from './timeline.js';
import { Minimap } from './minimap.js';
import { SidePanel } from './panel.js';
import { SearchBox } from './search.js';

const HINT_STORAGE_KEY = 'dusunce-nehri-hint-dismissed';
const THEME_STORAGE_KEY = 'dusunce-nehri-theme';

function initTheme() {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  applyTheme(theme);

  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.addEventListener('click', () => {
      const next = store.getState().theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      localStorage.setItem(THEME_STORAGE_KEY, next);
    });
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  store.setState({ theme });
}

function parseUrlHash() {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw) return {};
  const params = new URLSearchParams(raw);
  const parsed = {};

  const t = params.get('t');
  if (t) parsed.t = t;

  const y = params.get('y');
  if (y !== null && y !== '' && !Number.isNaN(Number(y))) {
    parsed.y = Math.max(TIME_DOMAIN[0], Math.min(TIME_DOMAIN[1], Math.round(Number(y))));
  }

  const idea = params.get('idea');
  if (idea && IDEAS[idea]) {
    parsed.idea = idea;
  }

  const schoolsRaw = params.get('schools');
  if (schoolsRaw) {
    const valid = schoolsRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => SCHOOLS[s]);
    if (valid.length > 0) parsed.schools = valid;
  }

  return parsed;
}

function syncUrlHash() {
  const { selectedThinkerId, cursorYear, activeIdea, activeSchools } = store.getState();
  const params = new URLSearchParams();

  if (selectedThinkerId) params.set('t', selectedThinkerId);
  if (cursorYear !== null && cursorYear !== undefined) params.set('y', String(cursorYear));
  if (activeIdea) params.set('idea', activeIdea);
  if (Array.isArray(activeSchools) && activeSchools.length > 0) {
    params.set('schools', activeSchools.join(','));
  }

  const next = params.toString();
  const targetUrl = next ? `${window.location.pathname}${window.location.search}#${next}` : `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, '', targetUrl);
}

function renderSchoolFilters(thinkers, activeSchools, onToggleSchool, onClearSchools) {
  const container = document.getElementById('legend-items');
  const clearBtn = document.getElementById('school-filter-clear');
  if (!container) return;

  const counts = new Map();
  for (const t of thinkers) {
    counts.set(t.school, (counts.get(t.school) || 0) + 1);
  }

  const entries = Object.values(SCHOOLS).filter((s) => (counts.get(s.id) || 0) > 0);
  const activeSet = new Set(activeSchools || []);
  const hasFilter = activeSet.size > 0;

  container.innerHTML = entries
    .map((s) => {
      const isActive = activeSet.has(s.id);
      const isMuted = hasFilter && !isActive;
      const cls = `school-pill${isActive ? ' is-active' : ''}${isMuted ? ' is-muted' : ''}`;
      return `
        <button
          type="button"
          class="${cls}"
          data-school-id="${escapeHtml(s.id)}"
          aria-pressed="${isActive ? 'true' : 'false'}"
          title="${escapeHtml(s.label)} okulunu filtrele"
        >
          <span class="legend-swatch" style="background: var(${s.cssVar})"></span>
          <span>${escapeHtml(s.shortLabel || s.label)}</span>
          <span class="school-pill-count">${counts.get(s.id)}</span>
        </button>`;
    })
    .join('');

  if (clearBtn) {
    clearBtn.hidden = !hasFilter;
  }

  if (!container.dataset.bound) {
    container.dataset.bound = '1';
    container.addEventListener('click', (event) => {
      const pill = event.target.closest('[data-school-id]');
      if (!pill) return;
      onToggleSchool(pill.dataset.schoolId);
    });
    clearBtn?.addEventListener('click', onClearSchools);
  }
}

function updateEraButtons(activeEraId) {
  document.querySelectorAll('.era-btn[data-era]').forEach((btn) => {
    btn.classList.toggle('is-active', activeEraId !== null && btn.dataset.era === activeEraId);
  });
}

function bindEraButtons(timeline) {
  const buttons = document.querySelectorAll('.era-btn[data-era]');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const eraId = btn.dataset.era;
      const era = ERAS[eraId];
      if (!era) return;

      store.setState({ activeEra: eraId });
      updateEraButtons(eraId);

      if (eraId === 'all') {
        timeline.resetZoom();
      } else {
        timeline.zoomToDomain(era.domain, true);
      }
    });
  });
}

function bindZoomButtons(timeline) {
  const inBtn = document.getElementById('zoom-in-btn');
  const outBtn = document.getElementById('zoom-out-btn');
  const resetBtn = document.getElementById('zoom-reset-btn');

  inBtn?.addEventListener('click', () => timeline.zoomBy(1.55));
  outBtn?.addEventListener('click', () => timeline.zoomBy(1 / 1.55));
  resetBtn?.addEventListener('click', () => {
    store.setState({ activeEra: 'all' });
    updateEraButtons('all');
    timeline.resetZoom();
  });
}

function bindArrowButtons(timeline) {
  const buttons = document.querySelectorAll('.arrow-btn[data-arrow-mode]');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.arrowMode;
      buttons.forEach((b) => b.classList.toggle('is-active', b === btn));
      store.setState({ arrowMode: mode });
      timeline.setArrowMode(mode);
    });
  });
}

function initSymbolsPopover() {
  const btn = document.getElementById('symbols-toggle-btn');
  const popover = document.getElementById('symbols-popover');
  if (!btn || !popover) return { isOpen: () => false, close: () => {} };

  const setOpen = (open) => {
    popover.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(popover.hidden);
  });

  document.addEventListener('click', (event) => {
    if (!popover.hidden && !event.target.closest('.symbols-popover-wrap')) {
      setOpen(false);
    }
  });

  return {
    isOpen: () => !popover.hidden,
    close: () => setOpen(false)
  };
}

function initOnboardingHint() {
  const hint = document.getElementById('onboarding-hint');
  const dismissBtn = document.getElementById('onboarding-dismiss-btn');
  if (!hint) return { dismiss: () => {} };

  const dismissed = localStorage.getItem(HINT_STORAGE_KEY) === '1';
  hint.hidden = dismissed;

  const dismiss = () => {
    hint.hidden = true;
    localStorage.setItem(HINT_STORAGE_KEY, '1');
  };

  dismissBtn?.addEventListener('click', dismiss);
  return { dismiss };
}

async function bootstrap() {
  initTheme();

  const container = document.getElementById('timeline-container');
  const minimapContainer = document.getElementById('minimap-container');
  const panelEl = document.getElementById('side-panel');
  const backdropEl = document.getElementById('panel-backdrop');
  const cursorBtn = document.getElementById('cursor-toggle-btn');
  const offscreenCursorBtn = document.getElementById('cursor-offscreen-btn');
  const rangeLabelEl = document.getElementById('viewport-range-label');
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  const ideaSelect = document.getElementById('idea-select');
  const ideaBanner = document.getElementById('idea-banner');
  const ideaBannerTitle = document.getElementById('idea-banner-title');
  const ideaBannerDesc = document.getElementById('idea-banner-desc');
  const ideaBannerStats = document.getElementById('idea-banner-stats');
  const ideaClearBtn = document.getElementById('idea-clear-btn');

  if (ideaSelect) {
    for (const idea of Object.values(IDEAS)) {
      const opt = document.createElement('option');
      opt.value = idea.id;
      opt.textContent = idea.label;
      ideaSelect.appendChild(opt);
    }
  }

  const symbolsPopover = initSymbolsPopover();
  const onboardingHint = initOnboardingHint();

  try {
    const [thinkers, influences, events] = await Promise.all([
      loadThinkers(),
      loadInfluences(),
      loadEvents()
    ]);

    let timeline = null;
    let minimap = null;
    let panel = null;
    let searchBox = null;

    const updateCursorButton = (active) => {
      if (!cursorBtn) return;
      cursorBtn.classList.toggle('is-active', active);
      cursorBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    };

    const syncMinimapHighlights = () => {
      if (!minimap || !timeline) return;
      const st = store.getState();
      minimap.updateHighlights({
        activeSchools: st.activeSchools.length > 0 ? new Set(st.activeSchools) : null,
        ideaNodeIds: timeline.ideaNodeIds,
        selectedChain: timeline.selectedChain,
        cursorYear: st.cursorYear
      });
    };

    const updateOffscreenCursorPill = (cursorVisibility) => {
      if (!offscreenCursorBtn) return;
      if (!cursorVisibility || !cursorVisibility.active || cursorVisibility.inBounds || cursorVisibility.year === null) {
        offscreenCursorBtn.hidden = true;
        return;
      }
      const yearStr = formatYear(cursorVisibility.year);
      if (cursorVisibility.side === 'left') {
        offscreenCursorBtn.textContent = `← ${yearStr} yılına git`;
        offscreenCursorBtn.classList.add('is-left');
        offscreenCursorBtn.classList.remove('is-right');
      } else {
        offscreenCursorBtn.textContent = `${yearStr} yılına git →`;
        offscreenCursorBtn.classList.add('is-right');
        offscreenCursorBtn.classList.remove('is-left');
      }
      offscreenCursorBtn.hidden = false;
    };

    const renderYearPanel = (year) => {
      const grouped = getContemporaries(year, thinkers, LANES);
      const nearby = getNearbyEvents(year, events, 10);
      panel.showYear(year, grouped, nearby, {
        activeIdea: store.getState().activeIdea
      });
      timeline.setPanelOpen(true);
    };

    const renderSchoolBar = () => {
      renderSchoolFilters(
        thinkers,
        store.getState().activeSchools,
        (schoolId) => {
          const curr = new Set(store.getState().activeSchools);
          if (curr.has(schoolId)) {
            curr.delete(schoolId);
          } else {
            curr.add(schoolId);
          }
          applySchools(Array.from(curr));
        },
        () => applySchools([])
      );
    };

    const applySchools = (schoolIds) => {
      const clean = (schoolIds || []).filter((id) => SCHOOLS[id]);
      store.setState({ activeSchools: clean });
      timeline.setActiveSchools(clean);
      renderSchoolBar();
      syncMinimapHighlights();
      syncUrlHash();
    };

    const applyIdea = (ideaId) => {
      const normalized = ideaId && IDEAS[ideaId] ? ideaId : null;
      store.setState({ activeIdea: normalized });
      if (ideaSelect) {
        ideaSelect.value = normalized || '';
        ideaSelect.classList.toggle('is-active', Boolean(normalized));
      }

      const stats = timeline.setActiveIdea(normalized);
      if (normalized) {
        const meta = IDEAS[normalized];
        ideaBannerTitle.textContent = meta.label;
        ideaBannerDesc.textContent = meta.description;
        ideaBannerStats.textContent = `· ${stats.count} düşünür · ${stats.edgeCount} etki bağı`;
        ideaBanner.hidden = false;
      } else {
        ideaBanner.hidden = true;
      }

      // Açık düşünür panelinde fikir izi çip vurgusunu güncelle
      const selectedId = store.getState().selectedThinkerId;
      if (selectedId) {
        const thinker = timeline.graph.thinkersById.get(selectedId);
        const history = store.getState().thinkerHistory;
        const prevId = history.length > 0 ? history[history.length - 1] : null;
        panel.showThinker(thinker, timeline.selectedChain, timeline.graph, {
          returnToYear: store.getState().cursorYear,
          previousThinker: prevId ? timeline.graph.thinkersById.get(prevId) : null,
          activeIdea: normalized
        });
      } else if (store.getState().cursorYear !== null) {
        renderYearPanel(store.getState().cursorYear);
      }

      syncMinimapHighlights();
      syncUrlHash();
    };

    const setCursorYear = (year, options = {}) => {
      const { ensureVisible = false } = options;
      if (year === null || year === undefined) {
        store.setState({ cursorYear: null });
        updateCursorButton(false);
        timeline.setCursorYear(null);
        if (!store.getState().selectedThinkerId) {
          panel.close();
          timeline.setPanelOpen(false);
        }
        syncMinimapHighlights();
        syncUrlHash();
        return;
      }

      const clamped = Math.max(TIME_DOMAIN[0], Math.min(TIME_DOMAIN[1], Math.round(year)));
      store.setState({ cursorYear: clamped, selectedThinkerId: null, thinkerHistory: [] });
      updateCursorButton(true);
      timeline.setSelectedThinker(null);
      timeline.setCursorYear(clamped);
      renderYearPanel(clamped);
      if (ensureVisible) {
        timeline.ensureYearVisible(clamped);
      }
      syncMinimapHighlights();
      syncUrlHash();
    };

    const selectThinker = (id, options = {}) => {
      const { ensureVisible = false, fromRelation = false, isBack = false } = options;
      const prevSelectedId = store.getState().selectedThinkerId;
      let nextHistory = store.getState().thinkerHistory.slice();

      if (!id) {
        nextHistory = [];
      } else if (isBack) {
        if (nextHistory.length > 0) nextHistory.pop();
      } else if (fromRelation && prevSelectedId && prevSelectedId !== id) {
        nextHistory.push(prevSelectedId);
      } else if (!fromRelation) {
        nextHistory = [];
      }

      store.setState({ selectedThinkerId: id || null, thinkerHistory: nextHistory });
      const chain = timeline.setSelectedThinker(id);
      const activeCursorYear = store.getState().cursorYear;
      const activeIdea = store.getState().activeIdea;

      if (id) {
        onboardingHint.dismiss();
        const thinker = timeline.graph.thinkersById.get(id);
        const prevId = nextHistory.length > 0 ? nextHistory[nextHistory.length - 1] : null;
        panel.showThinker(thinker, chain, timeline.graph, {
          returnToYear: activeCursorYear,
          previousThinker: prevId ? timeline.graph.thinkersById.get(prevId) : null,
          activeIdea
        });
        timeline.setPanelOpen(true);
        if (ensureVisible) {
          timeline.ensureThinkerVisible(id);
        }
      } else if (activeCursorYear !== null) {
        renderYearPanel(activeCursorYear);
      } else {
        panel.close();
        timeline.setPanelOpen(false);
      }

      syncMinimapHighlights();
      syncUrlHash();
    };

    panel = new SidePanel(panelEl, backdropEl, {
      onSelectThinker: (id) => selectThinker(id, { ensureVisible: true, fromRelation: true }),
      onGoBack: () => {
        const history = store.getState().thinkerHistory;
        if (history.length === 0) return;
        const targetId = history[history.length - 1];
        selectThinker(targetId, { ensureVisible: true, isBack: true });
      },
      onFocusThinker: (id) => timeline.focusThinker(id),
      onSelectIdea: (ideaId) => {
        const next = store.getState().activeIdea === ideaId ? null : ideaId;
        applyIdea(next);
      },
      onReturnToYear: () => selectThinker(null),
      onStepYear: (delta) => {
        const curr = store.getState().cursorYear ?? 1258;
        setCursorYear(curr + delta);
      },
      onJumpYear: (year) => setCursorYear(year),
      onClose: () => {
        if (store.getState().selectedThinkerId) {
          selectThinker(null);
        } else if (store.getState().cursorYear !== null) {
          setCursorYear(null);
        } else {
          panel.close();
          timeline.setPanelOpen(false);
        }
      }
    });

    minimap = new Minimap(minimapContainer, thinkers, {
      onNavigate: (domain) => {
        timeline.zoomToDomain(domain, false);
      }
    });

    timeline = new Timeline(container, thinkers, influences, events, {
      arrowMode: store.getState().arrowMode,
      onHover: (id) => {
        store.setState({ hoveredThinkerId: id });
        timeline.setHoveredThinker(id);
      },
      onSelect: (id) => selectThinker(id, { ensureVisible: false, fromRelation: false }),
      onCursorChange: (year) => {
        store.setState({ cursorYear: year, selectedThinkerId: null, thinkerHistory: [] });
        timeline.setSelectedThinker(null);
        renderYearPanel(year);
        syncMinimapHighlights();
        syncUrlHash();
      },
      onEventClick: (year) => setCursorYear(year, { ensureVisible: true }),
      onToggleLane: (laneId) => {
        const next = new Set(store.getState().collapsedLanes);
        if (next.has(laneId)) {
          next.delete(laneId);
        } else {
          next.add(laneId);
        }
        const list = Array.from(next);
        store.setState({ collapsedLanes: list });
        timeline.setCollapsedLanes(list);
      },
      onViewportChange: ({ domain, cursorVisibility }) => {
        store.setState({ visibleDomain: domain });
        minimap?.updateViewport(domain);

        if (rangeLabelEl) {
          const d0 = Math.max(TIME_DOMAIN[0], Math.min(TIME_DOMAIN[1], domain[0]));
          const d1 = Math.max(TIME_DOMAIN[0], Math.min(TIME_DOMAIN[1], domain[1]));
          rangeLabelEl.textContent = `${formatYear(d0)} – ${formatYear(d1)}`;
        }

        const detectedEra = detectEraForDomain(domain);
        if (detectedEra !== store.getState().activeEra) {
          store.setState({ activeEra: detectedEra });
          updateEraButtons(detectedEra);
        }

        updateOffscreenCursorPill(cursorVisibility);
      }
    });

    renderSchoolBar();
    minimap.updateViewport(timeline.xScale.domain());

    cursorBtn?.addEventListener('click', () => {
      const curr = store.getState().cursorYear;
      if (curr !== null) {
        setCursorYear(null);
      } else {
        const defaultYear = store.getState().activeEra === 'all' ? 1258 : timeline.getVisibleMidYear();
        setCursorYear(defaultYear, { ensureVisible: true });
      }
    });

    offscreenCursorBtn?.addEventListener('click', () => {
      const y = store.getState().cursorYear;
      if (y !== null) {
        timeline.panToYear(y);
      }
    });

    ideaSelect?.addEventListener('change', () => {
      applyIdea(ideaSelect.value);
    });

    ideaClearBtn?.addEventListener('click', () => {
      applyIdea(null);
    });

    if (searchInput && searchResults) {
      searchBox = new SearchBox(searchInput, searchResults, thinkers, {
        onSelect: (id) => {
          selectThinker(id, { ensureVisible: false, fromRelation: false });
          requestAnimationFrame(() => {
            timeline.focusThinker(id);
          });
        }
      });
    }

    document.addEventListener('keydown', (event) => {
      const inEditable = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');

      if (event.key === 'Escape') {
        if (symbolsPopover.isOpen()) {
          symbolsPopover.close();
          return;
        }
        if (searchBox?.isOpen()) {
          searchBox.close();
          searchInput?.blur();
          return;
        }
        if (store.getState().selectedThinkerId) {
          selectThinker(null);
          return;
        }
        if (store.getState().cursorYear !== null) {
          setCursorYear(null);
        }
        return;
      }

      if (!inEditable && !event.metaKey && !event.ctrlKey && !event.altKey) {
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          timeline.zoomBy(1.4);
        } else if (event.key === '-' || event.key === '_') {
          event.preventDefault();
          timeline.zoomBy(1 / 1.4);
        }
      }
    });

    bindEraButtons(timeline);
    bindArrowButtons(timeline);
    bindZoomButtons(timeline);

    // URL hash durumunu geri yükle
    const restored = parseUrlHash();
    if (restored.schools) {
      applySchools(restored.schools);
    }
    if (restored.idea) {
      applyIdea(restored.idea);
    }
    if (restored.y !== undefined) {
      setCursorYear(restored.y);
    }
    if (restored.t && timeline.graph.thinkersById.has(restored.t)) {
      selectThinker(restored.t, { ensureVisible: false, fromRelation: false });
      requestAnimationFrame(() => timeline.focusThinker(restored.t));
    }

    const observer = new ResizeObserver(() => {
      timeline.resize();
      minimap.resize();
    });
    observer.observe(container);
    if (minimapContainer) {
      observer.observe(minimapContainer);
    }
  } catch (err) {
    console.error(err);
    container.innerHTML = `<div style="padding:24px;color:var(--accent);">Veri yüklenirken hata oluştu: ${escapeHtml(err.message)}</div>`;
  }
}

bootstrap();
