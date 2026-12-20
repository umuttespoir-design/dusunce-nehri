/**
 * Düşünce Nehri — Etkileşimli Minimap (genel bakış & hızlı gezinme şeridi)
 */

import { TIME_DOMAIN, CURRENT_YEAR, LANES, getSchoolColor, formatYear } from './config.js';

const MIN_SPAN_YEARS = 90;
const PAD_X = 4;

export class Minimap {
  /**
   * @param {HTMLElement} container
   * @param {Array} thinkers
   * @param {object} options
   */
  constructor(container, thinkers, options = {}) {
    this.container = container;
    this.thinkers = thinkers;
    this.onNavigate = options.onNavigate || (() => {});
    this.domain = [...TIME_DOMAIN];
    this.highlights = {
      activeSchools: null,
      ideaNodeIds: null,
      selectedChain: null,
      cursorYear: null
    };
    this._isSyncing = false;
    this._width = 800;
    this._height = 36;
    this.xScale = d3.scaleLinear().domain(TIME_DOMAIN).range([PAD_X, this._width - PAD_X]);

    this._initSvg();
    this._bindInteractions();
    this.resize();
  }

  _initSvg() {
    this.container.innerHTML = '';
    this.svg = d3
      .select(this.container)
      .append('svg')
      .attr('class', 'minimap-svg')
      .attr('role', 'slider')
      .attr('aria-label', 'Zaman çizelgesi görünür aralık kaydırıcısı');

    this.lanesLayer = this.svg.append('g').attr('class', 'minimap-lanes');
    this.ticksLayer = this.svg.append('g').attr('class', 'minimap-ticks');
    this.cursorLine = this.svg
      .append('line')
      .attr('class', 'minimap-cursor-line')
      .style('display', 'none');

    this.labelsLayer = this.svg.append('g').attr('class', 'minimap-labels');

    this.maskLeft = this.svg.append('rect').attr('class', 'minimap-mask minimap-mask-left');
    this.maskRight = this.svg.append('rect').attr('class', 'minimap-mask minimap-mask-right');

    this.windowRect = this.svg
      .append('rect')
      .attr('class', 'minimap-brush-window')
      .attr('rx', 3)
      .attr('ry', 3);

    this.handleLeft = this.svg
      .append('rect')
      .attr('class', 'minimap-handle minimap-handle-left')
      .attr('width', 5)
      .attr('rx', 2)
      .attr('ry', 2);

    this.handleRight = this.svg
      .append('rect')
      .attr('class', 'minimap-handle minimap-handle-right')
      .attr('width', 5)
      .attr('rx', 2)
      .attr('ry', 2);

    // Sabit yıl ipuçları
    this.labelStart = this.labelsLayer
      .append('text')
      .attr('class', 'minimap-label')
      .attr('text-anchor', 'start')
      .text(formatYear(-700));
    this.labelMid = this.labelsLayer
      .append('text')
      .attr('class', 'minimap-label')
      .attr('text-anchor', 'middle')
      .text('1');
    this.labelEnd = this.labelsLayer
      .append('text')
      .attr('class', 'minimap-label')
      .attr('text-anchor', 'end')
      .text(formatYear(CURRENT_YEAR));
  }

  _bindInteractions() {
    const self = this;

    // Arka plana tıklama -> mevcut genişliği tıklanan yılda ortala
    this.svg.on('click', (event) => {
      if (event.target.classList.contains('minimap-brush-window') || event.target.classList.contains('minimap-handle')) {
        return;
      }
      const [px] = d3.pointer(event, self.svg.node());
      const clickedYear = self.xScale.invert(px);
      const span = Math.max(MIN_SPAN_YEARS, self.domain[1] - self.domain[0]);
      self._emitClampedDomain(clickedYear - span / 2, clickedYear + span / 2);
    });

    // Görünüm penceresini sürükleyerek kaydır (pan)
    let dragOffsetYears = 0;
    let dragSpanYears = 0;

    const windowDrag = d3
      .drag()
      .container(() => self.svg.node())
      .on('start', (event) => {
        event.sourceEvent?.stopPropagation();
        self.windowRect.classed('is-dragging', true);
        const startYear = self.xScale.invert(event.x);
        dragOffsetYears = startYear - self.domain[0];
        dragSpanYears = Math.max(MIN_SPAN_YEARS, self.domain[1] - self.domain[0]);
      })
      .on('drag', (event) => {
        const yearAtPointer = self.xScale.invert(event.x);
        self._emitClampedDomain(yearAtPointer - dragOffsetYears, yearAtPointer - dragOffsetYears + dragSpanYears);
      })
      .on('end', () => {
        self.windowRect.classed('is-dragging', false);
      });

    this.windowRect.call(windowDrag);

    // Sol kenar tutamacı (zoom/resize)
    const leftDrag = d3
      .drag()
      .container(() => self.svg.node())
      .on('start', (event) => {
        event.sourceEvent?.stopPropagation();
      })
      .on('drag', (event) => {
        const raw = self.xScale.invert(event.x);
        const clamped = Math.max(TIME_DOMAIN[0], Math.min(self.domain[1] - MIN_SPAN_YEARS, raw));
        self._emitDomain([clamped, self.domain[1]]);
      });

    // Sağ kenar tutamacı (zoom/resize)
    const rightDrag = d3
      .drag()
      .container(() => self.svg.node())
      .on('start', (event) => {
        event.sourceEvent?.stopPropagation();
      })
      .on('drag', (event) => {
        const raw = self.xScale.invert(event.x);
        const clamped = Math.min(TIME_DOMAIN[1], Math.max(self.domain[0] + MIN_SPAN_YEARS, raw));
        self._emitDomain([self.domain[0], clamped]);
      });

    this.handleLeft.call(leftDrag);
    this.handleRight.call(rightDrag);
  }

  _emitClampedDomain(d0, d1) {
    const span = Math.min(TIME_DOMAIN[1] - TIME_DOMAIN[0], Math.max(MIN_SPAN_YEARS, d1 - d0));
    let start = d0;
    let end = start + span;
    if (start < TIME_DOMAIN[0]) {
      start = TIME_DOMAIN[0];
      end = start + span;
    }
    if (end > TIME_DOMAIN[1]) {
      end = TIME_DOMAIN[1];
      start = end - span;
    }
    this._emitDomain([start, end]);
  }

  _emitDomain(nextDomain) {
    if (this._isSyncing) return;
    this.domain = nextDomain;
    this._renderBrush();
    this.onNavigate(nextDomain);
  }

  resize() {
    const rect = this.container.getBoundingClientRect();
    this._width = Math.max(200, Math.floor(rect.width));
    this._height = Math.max(24, Math.floor(rect.height || 36));
    this.xScale.range([PAD_X, this._width - PAD_X]);

    this.svg
      .attr('width', this._width)
      .attr('height', this._height)
      .attr('viewBox', `0 0 ${this._width} ${this._height}`);

    this._renderBase();
    this._renderHighlights();
    this._renderBrush();
  }

  _renderBase() {
    const labelGutter = 12;
    const plotTop = 3;
    const plotHeight = Math.max(12, this._height - plotTop - labelGutter);
    const laneH = plotHeight / LANES.length;
    const laneIndexMap = new Map(LANES.map((l, i) => [l.id, i]));

    const bands = this.lanesLayer.selectAll('rect.minimap-lane-bg').data(LANES, (d) => d.id);
    bands
      .enter()
      .append('rect')
      .attr('class', (_, i) => `minimap-lane-bg ${i % 2 === 0 ? 'is-even' : 'is-odd'}`)
      .merge(bands)
      .attr('x', PAD_X)
      .attr('width', Math.max(0, this._width - PAD_X * 2))
      .attr('y', (_, i) => plotTop + i * laneH)
      .attr('height', laneH);
    bands.exit().remove();

    const ticks = this.ticksLayer.selectAll('rect.minimap-tick').data(this.thinkers, (d) => d.id);
    ticks
      .enter()
      .append('rect')
      .attr('class', 'minimap-tick')
      .merge(ticks)
      .attr('x', (d) => this.xScale(d.birth))
      .attr('width', (d) => {
        const end = d.death ?? CURRENT_YEAR;
        return Math.max(2.2, this.xScale(end) - this.xScale(d.birth));
      })
      .attr('y', (d) => {
        const idx = laneIndexMap.get(d.lane) ?? 0;
        return plotTop + idx * laneH + Math.max(0.4, (laneH - 2.4) / 2);
      })
      .attr('height', Math.max(2, Math.min(3, laneH - 1)))
      .attr('fill', (d) => getSchoolColor(d.school));
    ticks.exit().remove();

    const labelY = this._height - 2;
    this.labelStart.attr('x', PAD_X + 2).attr('y', labelY);
    this.labelMid.attr('x', this.xScale(1)).attr('y', labelY);
    this.labelEnd.attr('x', this._width - PAD_X - 2).attr('y', labelY);
  }

  _renderHighlights() {
    const { activeSchools, ideaNodeIds, selectedChain, cursorYear } = this.highlights;

    this.ticksLayer.selectAll('rect.minimap-tick').classed('is-dimmed', (d) => {
      if (selectedChain) return !selectedChain.allNodeIds.has(d.id);
      const schoolOk = !activeSchools || activeSchools.has(d.school);
      if (cursorYear !== null && ideaNodeIds) {
        return !ideaNodeIds.has(d.id) || !schoolOk;
      }
      if (cursorYear !== null) {
        const end = d.death ?? CURRENT_YEAR;
        return !(d.birth <= cursorYear && end >= cursorYear) || !schoolOk;
      }
      if (ideaNodeIds) {
        return !ideaNodeIds.has(d.id) || !schoolOk;
      }
      if (activeSchools) {
        return !schoolOk;
      }
      return false;
    });

    if (cursorYear !== null && cursorYear !== undefined) {
      const cx = this.xScale(cursorYear);
      this.cursorLine
        .style('display', null)
        .attr('x1', cx)
        .attr('x2', cx)
        .attr('y1', 1)
        .attr('y2', this._height - 13);
    } else {
      this.cursorLine.style('display', 'none');
    }
  }

  _renderBrush() {
    const x0 = Math.max(PAD_X, Math.min(this._width - PAD_X, this.xScale(this.domain[0])));
    const x1 = Math.max(x0 + 8, Math.min(this._width - PAD_X, this.xScale(this.domain[1])));
    const w = Math.max(8, x1 - x0);
    const h = Math.max(14, this._height - 15);

    this.maskLeft
      .attr('x', PAD_X)
      .attr('y', 2)
      .attr('width', Math.max(0, x0 - PAD_X))
      .attr('height', h);

    this.maskRight
      .attr('x', x1)
      .attr('y', 2)
      .attr('width', Math.max(0, this._width - PAD_X - x1))
      .attr('height', h);

    this.windowRect
      .attr('x', x0)
      .attr('y', 2)
      .attr('width', w)
      .attr('height', h);

    const handleH = Math.max(12, h - 8);
    const handleY = 2 + (h - handleH) / 2;
    this.handleLeft.attr('x', x0 - 2.5).attr('y', handleY).attr('height', handleH);
    this.handleRight.attr('x', x1 - 2.5).attr('y', handleY).attr('height', handleH);

    this.svg.attr('aria-valuetext', `${formatYear(this.domain[0])} – ${formatYear(this.domain[1])}`);
  }

  /**
   * Ana zaman çizelgesinden görünür aralığı senkronize eder (geri bildirim döngüsü üretmez).
   * @param {[number, number]} domain
   */
  updateViewport(domain) {
    if (!Array.isArray(domain) || domain.length !== 2) return;
    this._isSyncing = true;
    this.domain = [
      Math.max(TIME_DOMAIN[0], domain[0]),
      Math.min(TIME_DOMAIN[1], domain[1])
    ];
    this._renderBrush();
    this._isSyncing = false;
  }

  /**
   * Aktif filtre ve vurgulara göre minimap çubuklarını günceller.
   * @param {object} highlights
   */
  updateHighlights(highlights = {}) {
    this.highlights = { ...this.highlights, ...highlights };
    this._renderHighlights();
  }
}
