/**
 * Düşünce Nehri — Sağ detay paneli (masaüstü overlay) ve kaydırılabilir alt çekmece (mobil)
 */

import {
  IDEAS,
  LANES,
  SCHOOLS,
  TIME_DOMAIN,
  formatYear,
  formatLifespan,
  getSchoolColor,
  escapeHtml
} from './config.js';

export class SidePanel {
  /**
   * @param {HTMLElement} panelEl
   * @param {HTMLElement} backdropEl
   * @param {object} options
   */
  constructor(panelEl, backdropEl, options = {}) {
    this.panelEl = panelEl;
    this.backdropEl = backdropEl;
    this.onSelectThinker = options.onSelectThinker || (() => {});
    this.onClose = options.onClose || (() => {});
    this.onStepYear = options.onStepYear || (() => {});
    this.onJumpYear = options.onJumpYear || (() => {});
    this.onReturnToYear = options.onReturnToYear || (() => {});
    this.onSelectIdea = options.onSelectIdea || (() => {});
    this.onFocusThinker = options.onFocusThinker || (() => {});
    this.onGoBack = options.onGoBack || (() => {});

    this._currentThinkerId = null;
    this._swipeStartY = null;
    this._swipeDeltaY = 0;

    this._bindEvents();
  }

  _bindEvents() {
    this.backdropEl?.addEventListener('click', () => this.onClose());

    this.panelEl.addEventListener('click', (event) => {
      const closeBtn = event.target.closest('[data-action="close-panel"]');
      if (closeBtn) {
        this.onClose();
        return;
      }

      const backBtn = event.target.closest('[data-action="go-back"]');
      if (backBtn) {
        this.onGoBack();
        return;
      }

      const focusBtn = event.target.closest('[data-action="focus-thinker"]');
      if (focusBtn && this._currentThinkerId) {
        this.onFocusThinker(this._currentThinkerId);
        return;
      }

      const returnBtn = event.target.closest('[data-action="return-to-year"]');
      if (returnBtn) {
        this.onReturnToYear();
        return;
      }

      const ideaBtn = event.target.closest('[data-idea-id]');
      if (ideaBtn) {
        const ideaId = ideaBtn.dataset.ideaId;
        if (ideaId) {
          this.onSelectIdea(ideaId);
        }
        return;
      }

      const stepBtn = event.target.closest('[data-year-delta]');
      if (stepBtn) {
        const delta = Number(stepBtn.dataset.yearDelta);
        if (!Number.isNaN(delta)) {
          this.onStepYear(delta);
        }
        return;
      }

      const jumpBtn = event.target.closest('[data-jump-year]');
      if (jumpBtn) {
        const year = Number(jumpBtn.dataset.jumpYear);
        if (!Number.isNaN(year)) {
          this.onJumpYear(year);
        }
        return;
      }

      const linkBtn = event.target.closest('[data-thinker-id]');
      if (linkBtn) {
        const targetId = linkBtn.dataset.thinkerId;
        if (targetId) {
          this.onSelectThinker(targetId);
        }
      }
    });

    // "Bu Yıl" panelindeki zaman kaydırıcısı (input eventinde odağı korumak için delege edilir)
    this.panelEl.addEventListener('input', (event) => {
      const scrubber = event.target.closest('.year-scrubber');
      if (scrubber) {
        const year = Number(scrubber.value);
        if (!Number.isNaN(year)) {
          this.onJumpYear(year);
        }
      }
    });

    // Mobil alt çekmece: aşağı sürükleyerek kapatma
    this.panelEl.addEventListener(
      'touchstart',
      (event) => {
        if (window.innerWidth > 768) return;
        const onHandleOrHeader = event.target.closest('.panel-handle, .panel-header');
        if (!onHandleOrHeader || this.panelEl.scrollTop > 0) return;
        if (event.target.closest('input, button, a')) return;
        this._swipeStartY = event.touches[0].clientY;
        this._swipeDeltaY = 0;
        this.panelEl.classList.add('is-dragging');
      },
      { passive: true }
    );

    this.panelEl.addEventListener(
      'touchmove',
      (event) => {
        if (this._swipeStartY === null) return;
        const dy = event.touches[0].clientY - this._swipeStartY;
        if (dy > 0) {
          this._swipeDeltaY = dy;
          this.panelEl.style.transform = `translateY(${dy}px)`;
        }
      },
      { passive: true }
    );

    const endSwipe = () => {
      if (this._swipeStartY === null) return;
      const dy = this._swipeDeltaY;
      this._swipeStartY = null;
      this._swipeDeltaY = 0;
      this.panelEl.classList.remove('is-dragging');
      this.panelEl.style.transform = '';
      if (dy > 64) {
        this.onClose();
      }
    };

    this.panelEl.addEventListener('touchend', endSwipe);
    this.panelEl.addEventListener('touchcancel', endSwipe);
  }

  /**
   * Seçili düşünürün detay kartını panelde gösterir.
   * @param {object} thinker
   * @param {object} chain
   * @param {object} graph
   * @param {object} options
   */
  showThinker(thinker, chain, graph, options = {}) {
    if (!thinker) {
      this.close();
      return;
    }

    this._currentThinkerId = thinker.id;
    this.panelEl.dataset.mode = 'thinker';

    const returnToYear = options.returnToYear ?? null;
    const previousThinker = options.previousThinker ?? null;
    const activeIdea = options.activeIdea ?? null;

    const actionButtons = [];
    if (previousThinker) {
      actionButtons.push(
        `<button type="button" class="panel-return-btn" data-action="go-back">← Önceki (${escapeHtml(previousThinker.name)})</button>`
      );
    }
    if (returnToYear !== null) {
      actionButtons.push(
        `<button type="button" class="panel-return-btn" data-action="return-to-year">← ${escapeHtml(formatYear(returnToYear))} yılına dön</button>`
      );
    }
    actionButtons.push(
      `<button type="button" class="panel-focus-btn" data-action="focus-thinker" title="Tuvalde bu düşünüre odaklan">Tuvalde göster</button>`
    );

    const laneObj = LANES.find((l) => l.id === thinker.lane);
    const laneLabel = laneObj ? laneObj.label : thinker.lane;
    const schoolObj = SCHOOLS[thinker.school];
    const schoolLabel = schoolObj ? schoolObj.label : thinker.school;
    const schoolColor = getSchoolColor(thinker.school);

    const directParents = chain ? chain.directParents : [];
    const directChildren = chain ? chain.directChildren : [];
    const ancestorCount = chain ? chain.ancestorCount : 0;
    const descendantCount = chain ? chain.descendantCount : 0;

    const ideasHtml = (thinker.ideas || [])
      .map((idea) => `<li>${escapeHtml(idea)}</li>`)
      .join('');

    const themeChipsHtml = (thinker.themes || [])
      .filter((id) => IDEAS[id])
      .map((id) => {
        const idea = IDEAS[id];
        const activeClass = activeIdea === id ? ' is-active' : '';
        return `<button type="button" class="panel-idea-chip${activeClass}" data-idea-id="${escapeHtml(id)}" aria-pressed="${activeIdea === id}">${escapeHtml(idea.label)}</button>`;
      })
      .join('');

    const worksHtml = (thinker.works || [])
      .map((w) => `<li class="work-item">${escapeHtml(w)}</li>`)
      .join('');

    const sourcesHtml = (thinker.sources || [])
      .map((s) => `<li>${escapeHtml(s)}</li>`)
      .join('');

    const parentsHtml = directParents.length
      ? directParents
          .map((edge) => {
            const p = graph.thinkersById.get(edge.from);
            if (!p) return '';
            return this._renderRelationCard(p, edge, 'from');
          })
          .join('')
      : '<p class="panel-empty">Bu haritada kayıtlı doğrudan öncül yok.</p>';

    const childrenHtml = directChildren.length
      ? directChildren
          .map((edge) => {
            const c = graph.thinkersById.get(edge.to);
            if (!c) return '';
            return this._renderRelationCard(c, edge, 'to');
          })
          .join('')
      : '<p class="panel-empty">Bu haritada kayıtlı doğrudan ardıl yok.</p>';

    this.panelEl.innerHTML = `
      <div class="panel-handle" aria-hidden="true"></div>
      <header class="panel-header">
        <div class="panel-action-bar">${actionButtons.join('')}</div>
        <div class="panel-header-top">
          <span class="panel-lane-badge">${escapeHtml(laneLabel)}</span>
          <button type="button" class="panel-close-btn" data-action="close-panel" aria-label="Paneli kapat">×</button>
        </div>
        <h2 class="panel-title">${escapeHtml(thinker.name)}</h2>
        <div class="panel-meta-row">
          <span class="panel-years">${escapeHtml(formatLifespan(thinker))}</span>
          ${thinker.circa ? '<span class="panel-circa-tag">Yaklaşık tarih</span>' : ''}
        </div>
        <div class="panel-place">${escapeHtml(thinker.place)}</div>
        <div class="panel-chips-row">
          <span class="panel-school-chip">
            <span class="panel-school-dot" style="background:${schoolColor}"></span>
            <span>${escapeHtml(schoolLabel)}</span>
          </span>
        </div>
      </header>

      <div class="panel-body">
        ${
          themeChipsHtml
            ? `<section class="panel-section">
                <h3 class="panel-section-title">Fikir İzleri</h3>
                <div class="panel-themes-row">${themeChipsHtml}</div>
              </section>`
            : ''
        }

        <section class="panel-chain-summary" aria-label="Etki zinciri özeti">
          <div class="chain-stat">
            <span class="chain-stat-value">${ancestorCount}</span>
            <span class="chain-stat-label">Öncül zincir</span>
          </div>
          <div class="chain-stat">
            <span class="chain-stat-value">${descendantCount}</span>
            <span class="chain-stat-label">Ardıl zincir</span>
          </div>
          <div class="chain-legend-mini">
            <span><i class="mini-line is-direct"></i>Doğrudan bağ</span>
            <span><i class="mini-line is-indirect"></i>Dolaylı zincir</span>
          </div>
        </section>

        <section class="panel-section">
          <h3 class="panel-section-title">Temel Fikirleri</h3>
          <ul class="panel-ideas-list">${ideasHtml}</ul>
        </section>

        <section class="panel-section">
          <h3 class="panel-section-title">Kimden Etkilendi</h3>
          <div class="relation-list">${parentsHtml}</div>
        </section>

        <section class="panel-section">
          <h3 class="panel-section-title">Kimi Etkiledi</h3>
          <div class="relation-list">${childrenHtml}</div>
        </section>

        <section class="panel-section">
          <h3 class="panel-section-title">Temel Eserleri</h3>
          <ul class="panel-works-list">${worksHtml}</ul>
        </section>

        <section class="panel-section panel-sources">
          <h3 class="panel-section-title">Kaynaklar</h3>
          <ul class="panel-sources-list">${sourcesHtml}</ul>
          ${
            thinker.wikidataId
              ? `<div class="panel-wikidata">Wikidata: <a href="https://www.wikidata.org/wiki/${encodeURIComponent(thinker.wikidataId)}" target="_blank" rel="noopener noreferrer">${escapeHtml(thinker.wikidataId)} ↗</a></div>`
              : ''
          }
        </section>
      </div>
    `;

    this.panelEl.scrollTop = 0;
    this.panelEl.classList.add('is-open');
    this.panelEl.parentElement?.classList.add('has-panel-open');
    this.panelEl.setAttribute('aria-hidden', 'false');
    if (this.backdropEl) {
      this.backdropEl.hidden = false;
    }
  }

  _renderRelationCard(person, edge, direction) {
    const schoolColor = getSchoolColor(person.school);
    const bridgeBadge = edge.crossLane ? '<span class="relation-bridge">Köprü</span>' : '';
    const arrowPrefix = direction === 'from' ? '←' : '→';

    return `
      <button type="button" class="relation-card" data-thinker-id="${escapeHtml(person.id)}">
        <div class="relation-card-top">
          <span class="relation-name">
            <span class="relation-dot" style="background:${schoolColor}"></span>
            <span>${arrowPrefix} ${escapeHtml(person.name)}</span>
          </span>
          <span class="relation-right">
            ${bridgeBadge}
            <span class="relation-years">${escapeHtml(formatLifespan(person))}</span>
          </span>
        </div>
        ${edge.note ? `<div class="relation-note">${escapeHtml(edge.note)}</div>` : ''}
      </button>
    `;
  }

  /**
   * Zaman imlecinin bulunduğu yıl için "Bu Yıl" paralel tarih görünümünü açar/günceller.
   * Range kaydırıcısı sürüklenirken odağı kaybetmemek için yerinde güncelleme yapar.
   * @param {number} year
   * @param {{ total: number, groups: Array }} groupedContemporaries
   * @param {Array} nearbyEvents
   * @param {object} options
   */
  showYear(year, groupedContemporaries, nearbyEvents, options = {}) {
    this._currentThinkerId = null;
    const yearStr = formatYear(year);
    const totalAlive = groupedContemporaries.total;
    const totalEvents = nearbyEvents.length;
    const activeIdea = options.activeIdea ? IDEAS[options.activeIdea] : null;
    const ideaMatchCount = activeIdea
      ? groupedContemporaries.groups.reduce(
          (acc, g) => acc + g.thinkers.filter((t) => t.themes?.includes(activeIdea.id)).length,
          0
        )
      : 0;

    const groupsHtml = totalAlive
      ? groupedContemporaries.groups
          .map(({ lane, thinkers }) => {
            const cards = thinkers
              .map((t) => {
                const age = Math.max(0, year - t.birth);
                const ageLabel = t.circa ? `~${age} yaşında` : `${age} yaşında`;
                const schoolColor = getSchoolColor(t.school);
                const isIdeaMatch = activeIdea && Array.isArray(t.themes) && t.themes.includes(activeIdea.id);
                const ideaTag = isIdeaMatch ? '<span class="year-idea-tag">Fikir İzi</span>' : '';
                return `
                  <button type="button" class="relation-card year-thinker-card${isIdeaMatch ? ' is-idea-match' : ''}" data-thinker-id="${escapeHtml(t.id)}">
                    <div class="relation-card-top">
                      <span class="relation-name">
                        <span class="relation-dot" style="background:${schoolColor}"></span>
                        <span>${escapeHtml(t.name)}</span>
                      </span>
                      <span class="relation-right">
                        ${ideaTag}
                        <span class="relation-years">${escapeHtml(ageLabel)}</span>
                      </span>
                    </div>
                  </button>
                `;
              })
              .join('');

            return `
              <div class="year-lane-group">
                <div class="year-lane-title">${escapeHtml(lane.label)} <span>(${thinkers.length})</span></div>
                <div class="relation-list">${cards}</div>
              </div>
            `;
          })
          .join('')
      : '<p class="panel-empty">Bu yıl için kayıtlı hayatta düşünür bulunamadı.</p>';

    const eventsHtml = totalEvents
      ? nearbyEvents
          .map((ev) => {
            const diff = ev.year - year;
            const diffLabel = diff === 0 ? 'Tam bu yıl' : diff > 0 ? `+${diff} yıl` : `${diff} yıl`;
            const prefix = ev.circa ? '~' : '';
            return `
              <button type="button" class="relation-card event-card" data-jump-year="${ev.year}">
                <div class="relation-card-top">
                  <span class="event-year-badge">${escapeHtml(prefix + formatYear(ev.year))}</span>
                  <span class="relation-years">${escapeHtml(diffLabel)}</span>
                </div>
                <div class="event-card-title">${escapeHtml(ev.title)}</div>
                <div class="relation-note">${escapeHtml(ev.summary)}</div>
              </button>
            `;
          })
          .join('')
      : '<p class="panel-empty">±10 yıl aralığında kayıtlı tarihsel olay yok.</p>';

    const ideaBannerHtml = activeIdea
      ? `Fikir İzi: <strong>${escapeHtml(activeIdea.label)}</strong> (${ideaMatchCount} çağdaş bu izde)`
      : '';

    const bodyHtml = `
      <section class="panel-section">
        <h3 class="panel-section-title">Hayatta Olan Düşünürler</h3>
        <div class="year-groups-list">${groupsHtml}</div>
      </section>

      <section class="panel-section">
        <h3 class="panel-section-title">Yakın Tarihsel Olaylar (±10 yıl)</h3>
        <div class="relation-list">${eventsHtml}</div>
      </section>
    `;

    // Zaten yıl modundaysa DOM'u baştan kurma (range scrubber odağını koru)
    if (this.panelEl.dataset.mode === 'year') {
      const titleEl = this.panelEl.querySelector('.panel-title');
      const placeEl = this.panelEl.querySelector('.panel-place');
      const scrubberEl = this.panelEl.querySelector('.year-scrubber');
      const ideaSummaryEl = this.panelEl.querySelector('.year-idea-summary');
      const bodyEl = this.panelEl.querySelector('.panel-body');

      if (titleEl) titleEl.textContent = `Bu Yıl: ${yearStr}`;
      if (placeEl) placeEl.textContent = `${totalAlive} düşünür hayatta · ${totalEvents} yakın olay (±10 yıl)`;
      if (scrubberEl && document.activeElement !== scrubberEl) {
        scrubberEl.value = String(year);
      }
      if (ideaSummaryEl) {
        ideaSummaryEl.innerHTML = ideaBannerHtml;
        ideaSummaryEl.hidden = !activeIdea;
      }
      if (bodyEl) bodyEl.innerHTML = bodyHtml;
    } else {
      this.panelEl.dataset.mode = 'year';
      this.panelEl.innerHTML = `
        <div class="panel-handle" aria-hidden="true"></div>
        <header class="panel-header">
          <div class="panel-header-top">
            <span class="panel-lane-badge">Paralel Tarih · Zaman İmleci</span>
            <button type="button" class="panel-close-btn" data-action="close-panel" aria-label="Paneli kapat">×</button>
          </div>
          <h2 class="panel-title">Bu Yıl: ${escapeHtml(yearStr)}</h2>
          <div class="panel-place">${totalAlive} düşünür hayatta · ${totalEvents} yakın olay (±10 yıl)</div>
          <div class="year-idea-summary"${activeIdea ? '' : ' hidden'}>${ideaBannerHtml}</div>

          <div class="year-scrubber-wrap">
            <input
              type="range"
              class="year-scrubber"
              min="${TIME_DOMAIN[0]}"
              max="2026"
              value="${year}"
              aria-label="Yıl kaydırıcısı"
            />
            <div class="year-scrubber-labels">
              <span>${formatYear(TIME_DOMAIN[0])}</span>
              <span>1</span>
              <span>1000</span>
              <span>2026</span>
            </div>
          </div>

          <div class="year-step-controls" role="group" aria-label="Yıl adımları">
            <button type="button" class="step-btn" data-year-delta="-10">−10 yıl</button>
            <button type="button" class="step-btn" data-year-delta="-1">−1</button>
            <button type="button" class="step-btn" data-year-delta="1">+1</button>
            <button type="button" class="step-btn" data-year-delta="10">+10 yıl</button>
          </div>

          <div class="year-quick-jumps">
            <span class="quick-label">Hızlı git:</span>
            <button type="button" class="quick-chip" data-jump-year="-350">MÖ 350</button>
            <button type="button" class="quick-chip" data-jump-year="1000">1000</button>
            <button type="button" class="quick-chip" data-jump-year="1258">1258</button>
            <button type="button" class="quick-chip" data-jump-year="1650">1650</button>
            <button type="button" class="quick-chip" data-jump-year="1859">1859</button>
          </div>
        </header>

        <div class="panel-body">${bodyHtml}</div>
      `;
    }

    this.panelEl.classList.add('is-open');
    this.panelEl.parentElement?.classList.add('has-panel-open');
    this.panelEl.setAttribute('aria-hidden', 'false');
    if (this.backdropEl) {
      this.backdropEl.hidden = false;
    }
  }

  close() {
    this._currentThinkerId = null;
    this.panelEl.dataset.mode = '';
    this.panelEl.classList.remove('is-open');
    this.panelEl.parentElement?.classList.remove('has-panel-open');
    this.panelEl.setAttribute('aria-hidden', 'true');
    if (this.backdropEl) {
      this.backdropEl.hidden = true;
    }
  }
}
