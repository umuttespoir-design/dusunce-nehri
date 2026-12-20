/**
 * Düşünce Nehri — Türkçe karakter uyumlu gelişmiş arama (isim, eser, fikir, okul, yer)
 */

import { LANES, SCHOOLS, formatLifespan, getSchoolColor, escapeHtml } from './config.js';

const TR_CHAR_MAP = {
  ç: 'c', Ç: 'c',
  ğ: 'g', Ğ: 'g',
  ı: 'i', I: 'i', İ: 'i', i: 'i',
  ö: 'o', Ö: 'o',
  ş: 's', Ş: 's',
  ü: 'u', Ü: 'u',
  â: 'a', Â: 'a',
  î: 'i', Î: 'i',
  û: 'u', Û: 'u',
  ā: 'a', Ā: 'a',
  ī: 'i', Ī: 'i',
  ū: 'u', Ū: 'u',
  ñ: 'n', Ñ: 'n',
  ś: 's', Ś: 's'
};

/**
 * Türkçe ve aksanlı karakterleri sadeleştirerek arama dostu küçük harfe çevirir.
 * @param {string} text
 * @returns {string}
 */
export function normalizeTurkish(text) {
  return String(text || '')
    .split('')
    .map((ch) => TR_CHAR_MAP[ch] ?? ch)
    .join('')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export class SearchBox {
  /**
   * @param {HTMLInputElement} inputEl
   * @param {HTMLElement} resultsEl
   * @param {Array} thinkers
   * @param {object} options
   */
  constructor(inputEl, resultsEl, thinkers, options = {}) {
    this.inputEl = inputEl;
    this.resultsEl = resultsEl;
    this.wrapEl = options.wrapEl || inputEl.closest('.search-wrap');
    this.clearBtn = options.clearBtn || document.getElementById('search-clear-btn');
    this.onSelect = options.onSelect || (() => {});
    this.activeIndex = -1;
    this.matches = [];

    const laneMap = new Map(LANES.map((l) => [l.id, l.label]));
    this.items = thinkers.map((t) => {
      const schoolLabel = SCHOOLS[t.school]?.label || t.school;
      const laneLabel = laneMap.get(t.lane) || t.lane;
      const works = Array.isArray(t.works) ? t.works : [];
      const ideas = Array.isArray(t.ideas) ? t.ideas : [];
      return {
        ...t,
        schoolLabel,
        laneLabel,
        works,
        ideas,
        normName: normalizeTurkish(t.name),
        normMeta: normalizeTurkish(`${t.place} ${schoolLabel} ${laneLabel}`),
        normWorks: works.map((w) => ({ raw: w, norm: normalizeTurkish(w) })),
        normIdeas: ideas.map((idea) => ({ raw: idea, norm: normalizeTurkish(idea) }))
      };
    });

    this._bindEvents();
    this._syncInputUi();
  }

  _syncInputUi() {
    const hasValue = Boolean(this.inputEl.value.trim());
    if (this.wrapEl) {
      this.wrapEl.classList.toggle('has-value', hasValue);
    }
    if (this.clearBtn) {
      this.clearBtn.hidden = !this.inputEl.value.length;
    }
  }

  _bindEvents() {
    this.inputEl.addEventListener('input', () => {
      this._syncInputUi();
      this._update(this.inputEl.value);
    });

    this.inputEl.addEventListener('focus', () => {
      this.wrapEl?.classList.add('is-focused');
      if (this.inputEl.value.trim()) {
        this._update(this.inputEl.value);
      }
    });

    this.inputEl.addEventListener('blur', () => {
      this.wrapEl?.classList.remove('is-focused');
    });

    this.clearBtn?.addEventListener('click', () => {
      this.inputEl.value = '';
      this._syncInputUi();
      this.close();
      this.inputEl.focus();
    });

    this.inputEl.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        if (this.matches.length === 0) return;
        event.preventDefault();
        this.activeIndex = (this.activeIndex + 1) % this.matches.length;
        this._renderResults();
      } else if (event.key === 'ArrowUp') {
        if (this.matches.length === 0) return;
        event.preventDefault();
        this.activeIndex = (this.activeIndex - 1 + this.matches.length) % this.matches.length;
        this._renderResults();
      } else if (event.key === 'Enter') {
        if (this.matches.length > 0) {
          event.preventDefault();
          const chosen = this.matches[Math.max(0, this.activeIndex)];
          if (chosen) this._choose(chosen.item.id);
        }
      } else if (event.key === 'Escape') {
        this.close();
        this.inputEl.blur();
      }
    });

    this.resultsEl.addEventListener('mousedown', (event) => {
      const itemEl = event.target.closest('[data-search-id]');
      if (itemEl) {
        event.preventDefault();
        this._choose(itemEl.dataset.searchId);
      }
    });

    document.addEventListener('click', (event) => {
      if (!event.target.closest('.search-wrap')) {
        this.close();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')
      ) {
        event.preventDefault();
        this.inputEl.focus();
      }
    });
  }

  _update(query) {
    const q = normalizeTurkish(query);
    if (!q) {
      this.matches = [];
      this.close();
      return;
    }

    const prefixMatches = [];
    const nameMatches = [];
    const workOrMetaMatches = [];
    const ideaMatches = [];

    for (const item of this.items) {
      if (item.normName.startsWith(q)) {
        prefixMatches.push({ item, snippet: '' });
      } else if (item.normName.includes(q)) {
        nameMatches.push({ item, snippet: '' });
      } else {
        const workHit = item.normWorks.find((w) => w.norm.includes(q));
        if (workHit) {
          workOrMetaMatches.push({ item, snippet: `Eser: ${workHit.raw}` });
        } else if (item.normMeta.includes(q)) {
          workOrMetaMatches.push({ item, snippet: `${item.place} · ${item.schoolLabel}` });
        } else {
          const ideaHit = item.normIdeas.find((idea) => idea.norm.includes(q));
          if (ideaHit) {
            ideaMatches.push({ item, snippet: `Fikir: ${ideaHit.raw}` });
          }
        }
      }
    }

    this.matches = [...prefixMatches, ...nameMatches, ...workOrMetaMatches, ...ideaMatches].slice(0, 10);
    this.activeIndex = this.matches.length > 0 ? 0 : -1;
    this._renderResults();
  }

  _renderResults() {
    if (this.matches.length === 0) {
      this.resultsEl.innerHTML = '<div class="search-empty">Eşleşen düşünür, eser veya fikir bulunamadı.</div>';
      this.resultsEl.hidden = false;
      return;
    }

    this.resultsEl.innerHTML = this.matches
      .map(({ item, snippet }, idx) => {
        const activeClass = idx === this.activeIndex ? ' is-active' : '';
        const snippetHtml = snippet
          ? `<span class="search-match-snippet">${escapeHtml(snippet)}</span>`
          : '';
        return `
          <button type="button" class="search-item${activeClass}" data-search-id="${escapeHtml(item.id)}" role="option" aria-selected="${idx === this.activeIndex}">
            <span class="search-item-main">
              <span class="search-dot" style="background:${getSchoolColor(item.school)}"></span>
              <span class="search-name">${escapeHtml(item.name)}</span>
            </span>
            <span class="search-meta">${escapeHtml(formatLifespan(item))} · ${escapeHtml(item.laneLabel)}</span>
            ${snippetHtml}
          </button>
        `;
      })
      .join('');

    this.resultsEl.hidden = false;
  }

  _choose(id) {
    this.close();
    this.inputEl.value = '';
    this._syncInputUi();
    this.inputEl.blur();
    this.onSelect(id);
  }

  isOpen() {
    return !this.resultsEl.hidden;
  }

  close() {
    this.resultsEl.hidden = true;
    this.activeIndex = -1;
  }
}
