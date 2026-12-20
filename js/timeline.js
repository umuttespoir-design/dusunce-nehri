/**
 * Düşünce Nehri — İki SVG'li (yapışkan eksen + dikey kaydırılabilir gövde) D3 zaman çizelgesi
 */

import {
  TIME_DOMAIN,
  LANES,
  SCHOOLS,
  formatYear,
  formatLifespan,
  getSchoolColor,
  escapeHtml,
  getShortLabel
} from './config.js';
import { packLanes, buildInfluenceGraph, computeInfluenceChain } from './data.js';
import { initArrowMarkers, ArrowLayer } from './arrows.js';
import { TimeCursor } from './cursor.js';

const COLLAPSED_LANE_HEIGHT = 38;
const BASE_ROW_STEP = 26;
const LANE_PAD_Y = 10;

export class Timeline {
  /**
   * @param {HTMLElement} container
   * @param {Array} thinkers
   * @param {Array} influences
   * @param {Array} events
   * @param {object} options
   */
  constructor(container, thinkers, influences = [], events = [], options = {}) {
    this.container = container;
    this.rawThinkers = thinkers;
    this.events = events;
    this.tooltipEl = options.tooltipEl || document.getElementById('tooltip');
    this.onHover = options.onHover || (() => {});
    this.onSelect = options.onSelect || (() => {});
    this.onCursorChange = options.onCursorChange || (() => {});
    this.onEventClick = options.onEventClick || (() => {});
    this.onToggleLane = options.onToggleLane || (() => {});
    this.onViewportChange = options.onViewportChange || (() => {});

    this.axisHeight = window.innerWidth <= 768 ? 40 : 42;
    this.barHeight = 18;
    this.minBarWidth = 10;
    this.panelReservedRight = 0;

    this.arrowMode = options.arrowMode || 'bridges';
    this.hoveredThinkerId = null;
    this.selectedThinkerId = null;
    this.selectedChain = null;
    this.cursorYear = null;
    this.activeIdea = null;
    this.ideaNodeIds = null;
    this.activeSchools = null;
    this.collapsedLanes = new Set();

    const { placed, laneMeta } = packLanes(thinkers, LANES, 10);
    this.thinkers = placed;
    this.laneMeta = laneMeta;
    this.graph = buildInfluenceGraph(placed, influences);
    this.nodePositions = new Map();

    // Hızlı metin genişliği ölçümü için offscreen canvas
    this._measureCanvas = document.createElement('canvas');
    this._measureCtx = this._measureCanvas.getContext('2d');

    this.currentTransform = d3.zoomIdentity;
    this.baseXScale = d3.scaleLinear().domain(TIME_DOMAIN);
    this.xScale = this.baseXScale.copy();

    this._panStartY = null;
    this._panStartScrollTop = 0;
    this._cursorVisibility = { active: false, inBounds: false, side: 'none', x: 0, year: null };

    this._initDom();
    this._initZoom();
    this.resize();
  }

  _getLabelColWidth() {
    return window.innerWidth <= 768 ? 96 : 186;
  }

  _measureLabelWidth(text) {
    if (this._measureCtx) {
      this._measureCtx.font = '500 11px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      return this._measureCtx.measureText(text).width + 2;
    }
    return text.length * 6.3 + 4;
  }

  _initDom() {
    this.container.innerHTML = '';

    this.viewportEl = document.createElement('div');
    this.viewportEl.className = 'timeline-viewport';

    this.axisWrapEl = document.createElement('div');
    this.axisWrapEl.className = 'timeline-axis-wrap';

    this.scrollEl = document.createElement('div');
    this.scrollEl.className = 'timeline-scroll';

    this.viewportEl.appendChild(this.axisWrapEl);
    this.viewportEl.appendChild(this.scrollEl);
    this.container.appendChild(this.viewportEl);

    this.viewportSel = d3.select(this.viewportEl);

    // Yapışkan üst eksen SVG
    this.axisSvg = d3
      .select(this.axisWrapEl)
      .append('svg')
      .attr('class', 'timeline-axis-svg');

    this.axisLayer = this.axisSvg.append('g').attr('class', 'axis-layer');
    this.eventsLayer = this.axisSvg.append('g').attr('class', 'events-layer');
    this.axisCursorLayer = this.axisSvg.append('g').attr('class', 'axis-cursor-layer');

    // Kaydırılabilir gövde SVG
    this.bodySvg = d3
      .select(this.scrollEl)
      .append('svg')
      .attr('class', 'timeline-body-svg')
      .on('click', (event) => {
        if (event.defaultPrevented) return;
        if (this.selectedThinkerId) {
          this.onSelect(null);
        }
      });

    this.defs = this.bodySvg.append('defs');
    initArrowMarkers(this.defs);
    this.bodyClipRect = this.defs
      .append('clipPath')
      .attr('id', 'body-chart-clip')
      .append('rect');

    this.lanesLayer = this.bodySvg.append('g').attr('class', 'lanes-layer');
    this.gridLayer = this.bodySvg.append('g').attr('class', 'grid-layer').attr('clip-path', 'url(#body-chart-clip)');
    this.riverLayer = this.bodySvg.append('g').attr('class', 'river-layer').attr('clip-path', 'url(#body-chart-clip)');
    this.arrowsLayer = this.bodySvg.append('g').attr('class', 'arrows-layer').attr('clip-path', 'url(#body-chart-clip)');
    this.barsLayer = this.bodySvg.append('g').attr('class', 'bars-layer').attr('clip-path', 'url(#body-chart-clip)');
    this.collapsedDotsLayer = this.bodySvg
      .append('g')
      .attr('class', 'collapsed-dots-layer')
      .attr('clip-path', 'url(#body-chart-clip)');
    this.labelsLayer = this.bodySvg.append('g').attr('class', 'lane-labels-layer');
    this.bodyCursorLayer = this.bodySvg
      .append('g')
      .attr('class', 'body-cursor-layer')
      .attr('clip-path', 'url(#body-chart-clip)');

    this.timeCursor = new TimeCursor(this.axisCursorLayer, this.bodyCursorLayer, {
      onYearChange: (year) => {
        this.cursorYear = year;
        this._renderArrows();
        this._updateThinkerFocusClasses();
        this._renderThinkerLabels();
        this.onCursorChange(year);
      }
    });

    this.arrowLayer = new ArrowLayer(this.arrowsLayer, this.graph.edges, {
      onEdgeHover: (event, edge) => {
        if (edge) {
          this._showEdgeTooltip(event, edge);
        } else {
          this._positionTooltip(event);
        }
      },
      onEdgeLeave: () => {
        this._hideTooltip();
      }
    });
  }

  _initZoom() {
    const self = this;

    this.zoom = d3
      .zoom()
      .scaleExtent([1, 28])
      .clickDistance(4)
      .filter((event) => {
        const target = event.target;
        if (
          target?.closest?.('.time-cursor-badge-group') ||
          target?.closest?.('.time-cursor-hit') ||
          target?.closest?.('.event-marker') ||
          target?.closest?.('.lane-label-group')
        ) {
          return false;
        }

        // Yerel dikey kaydırma çubuğu tıklamasını engelleme
        if (event.type === 'mousedown' || event.type === 'pointerdown') {
          const scrollRect = self.scrollEl.getBoundingClientRect();
          if (event.clientX > scrollRect.left + self.scrollEl.clientWidth) {
            return false;
          }
          if (event.button !== undefined && event.button !== 0) {
            return false;
          }
        }

        // Wheel: Shift tuşu veya sol başlık sütunu üzerindeyse dikey kaydırmaya izin ver
        if (event.type === 'wheel') {
          const canScrollY = self.scrollEl.scrollHeight > self.scrollEl.clientHeight + 2;
          if (canScrollY) {
            const rect = self.viewportEl.getBoundingClientRect();
            const pointerX = event.clientX - rect.left;
            if (event.shiftKey || pointerX < self.labelWidth) {
              return false;
            }
          }
          return true;
        }

        return !event.ctrlKey || event.type === 'wheel';
      })
      .on('start', (event) => {
        self.viewportSel.classed('is-panning', true);
        const src = event.sourceEvent;
        if (src && (src.type === 'mousedown' || src.type === 'pointerdown')) {
          self._panStartY = src.clientY;
          self._panStartScrollTop = self.scrollEl.scrollTop;
        } else if (src && src.type === 'touchstart' && src.touches?.length === 1) {
          self._panStartY = src.touches[0].clientY;
          self._panStartScrollTop = self.scrollEl.scrollTop;
        } else {
          self._panStartY = null;
        }
      })
      .on('zoom', (event) => {
        self.currentTransform = event.transform;
        self.xScale = self.currentTransform.rescaleX(self.baseXScale);

        // Gövde üzerinde tek parmak / fare sürüklemede 2B dikey kaydırma
        const src = event.sourceEvent;
        if (self._panStartY !== null && src) {
          let currY = null;
          if (src.type === 'mousemove' || src.type === 'pointermove') {
            currY = src.clientY;
          } else if (src.type === 'touchmove' && src.touches?.length === 1) {
            currY = src.touches[0].clientY;
          }
          if (currY !== null) {
            const dy = currY - self._panStartY;
            self.scrollEl.scrollTop = self._panStartScrollTop - dy;
          }
        }

        self._renderDynamic();
      })
      .on('end', () => {
        self.viewportSel.classed('is-panning', false);
        self._panStartY = null;
      });

    this.viewportSel.call(this.zoom);
  }

  /**
   * Masaüstü sağ panelin açık olup olmadığını kaydeder (tuval boyutunu değiştirmeden odak merkezler).
   * @param {boolean} isOpen
   */
  setPanelOpen(isOpen) {
    this.panelReservedRight = isOpen && window.innerWidth > 768 ? 384 : 0;
    this._renderCursor();
    this.onViewportChange({
      domain: this.xScale.domain(),
      scale: this.currentTransform.k,
      cursorVisibility: this._cursorVisibility
    });
  }

  /**
   * Konteyner ve şerit durumuna göre yerleşimi yeniden hesaplar ve çizer.
   */
  resize() {
    this.axisHeight = window.innerWidth <= 768 ? 40 : 42;
    this.axisWrapEl.style.flexBasis = `${this.axisHeight}px`;
    this.axisWrapEl.style.height = `${this.axisHeight}px`;

    this.labelWidth = this._getLabelColWidth();

    // Scrollbar genişliğini eksene sağ boşluk olarak yansıtıp 1:1 X hizalaması sağla
    const prevScrollTop = this.scrollEl.scrollTop;
    this._computeLaneGeometry(Math.max(240, this.scrollEl.clientHeight || this.container.clientHeight - this.axisHeight));
    this.bodySvg.attr('height', this.bodyHeight);

    const scrollbarW = Math.max(0, this.scrollEl.offsetWidth - this.scrollEl.clientWidth);
    this.axisWrapEl.style.paddingRight = `${scrollbarW}px`;

    this.width = Math.max(320, this.scrollEl.clientWidth || this.container.clientWidth);
    this.axisSvg.attr('width', this.width).attr('height', this.axisHeight).attr('viewBox', `0 0 ${this.width} ${this.axisHeight}`);
    this.bodySvg.attr('width', this.width).attr('height', this.bodyHeight).attr('viewBox', `0 0 ${this.width} ${this.bodyHeight}`);

    this.bodyClipRect
      .attr('x', this.labelWidth)
      .attr('y', 0)
      .attr('width', Math.max(10, this.width - this.labelWidth))
      .attr('height', this.bodyHeight);

    this.baseXScale.range([this.labelWidth + 14, this.width - 18]);
    this.xScale = this.currentTransform.rescaleX(this.baseXScale);

    this.zoom
      .translateExtent([
        [this.labelWidth, 0],
        [this.width, Math.max(this.bodyHeight, 400)]
      ])
      .extent([
        [this.labelWidth, 0],
        [this.width, Math.max(this.scrollEl.clientHeight, 240)]
      ]);

    this._renderStatic();
    this._renderDynamic();
    this.scrollEl.scrollTop = prevScrollTop;
  }

  _computeLaneGeometry(availableScrollHeight) {
    let baseTotal = 0;
    let expandedRowTotal = 0;

    for (const lane of LANES) {
      const meta = this.laneMeta.get(lane.id);
      if (this.collapsedLanes.has(lane.id)) {
        baseTotal += COLLAPSED_LANE_HEIGHT;
      } else {
        baseTotal += Math.max(66, meta.rowCount * BASE_ROW_STEP + LANE_PAD_Y * 2);
        expandedRowTotal += meta.rowCount;
      }
    }

    // Geniş ekranlarda boş alt alan kalmaması için satır adımlarını dengeli biçimde aç
    const extraPerRow =
      expandedRowTotal > 0 && baseTotal < availableScrollHeight
        ? Math.min(14, (availableScrollHeight - baseTotal) / expandedRowTotal)
        : 0;

    const rowStep = BASE_ROW_STEP + extraPerRow;
    let yCursor = 0;
    this.laneBoxes = new Map();

    for (let i = 0; i < LANES.length; i++) {
      const meta = this.laneMeta.get(LANES[i].id);
      const isCollapsed = this.collapsedLanes.has(meta.id);
      const laneH = isCollapsed
        ? COLLAPSED_LANE_HEIGHT
        : Math.max(66, meta.rowCount * rowStep + LANE_PAD_Y * 2);

      this.laneBoxes.set(meta.id, {
        ...meta,
        index: i,
        y: yCursor,
        height: laneH,
        rowStep,
        isCollapsed
      });
      yCursor += laneH;
    }

    this.bodyHeight = Math.max(availableScrollHeight, Math.ceil(yCursor) + 50);
  }

  _getFilteredLaneCount(laneId) {
    let count = 0;
    for (const t of this.thinkers) {
      if (t.lane !== laneId) continue;
      if (this.activeSchools && !this.activeSchools.has(t.school)) continue;
      count += 1;
    }
    return count;
  }

  _renderStatic() {
    const self = this;
    const laneList = Array.from(this.laneBoxes.values());

    // Gövde şerit arka planları
    const laneRows = this.lanesLayer.selectAll('g.lane-row').data(laneList, (d) => d.id);
    const laneEnter = laneRows.enter().append('g').attr('class', 'lane-row');
    laneEnter.append('rect').attr('class', (d) => `lane-bg ${d.index % 2 === 0 ? 'is-even' : 'is-odd'}`);
    laneEnter.append('line').attr('class', 'lane-divider');
    laneEnter.append('line').attr('class', 'lane-collapsed-guide');

    const laneMerged = laneEnter.merge(laneRows);
    laneMerged
      .select('.lane-bg')
      .attr('x', this.labelWidth)
      .attr('y', (d) => d.y)
      .attr('width', Math.max(0, this.width - this.labelWidth))
      .attr('height', (d) => d.height);

    laneMerged
      .select('.lane-divider')
      .attr('x1', 0)
      .attr('x2', this.width)
      .attr('y1', (d) => d.y + d.height)
      .attr('y2', (d) => d.y + d.height);

    laneMerged
      .select('.lane-collapsed-guide')
      .attr('x1', this.labelWidth + 6)
      .attr('x2', this.width - 6)
      .attr('y1', (d) => d.y + d.height / 2)
      .attr('y2', (d) => d.y + d.height / 2)
      .style('display', (d) => (d.isCollapsed ? null : 'none'));

    laneRows.exit().remove();

    // Sol şerit başlık sütunu (daralt/genişlet etkileşimli)
    this.labelsLayer.selectAll('*').remove();
    this.labelsLayer
      .append('rect')
      .attr('class', 'lane-label-bg')
      .attr('x', 0)
      .attr('y', 0)
      .attr('width', this.labelWidth)
      .attr('height', this.bodyHeight);

    this.labelsLayer
      .append('line')
      .attr('class', 'lane-label-divider')
      .attr('x1', this.labelWidth)
      .attr('x2', this.labelWidth)
      .attr('y1', 0)
      .attr('y2', this.bodyHeight);

    const isCompact = this.labelWidth < 130;
    const labelGroups = this.labelsLayer
      .selectAll('g.lane-label-group')
      .data(laneList, (d) => d.id)
      .enter()
      .append('g')
      .attr('class', (d) => `lane-label-group${d.isCollapsed ? ' is-collapsed' : ''}`)
      .attr('role', 'button')
      .attr('tabindex', '0')
      .attr('aria-expanded', (d) => (d.isCollapsed ? 'false' : 'true'))
      .attr('aria-label', (d) => `${d.label} şeridini ${d.isCollapsed ? 'genişlet' : 'daralt'}`)
      .attr('transform', (d) => `translate(0, ${d.y})`)
      .on('click', (event, d) => {
        event.stopPropagation();
        self.onToggleLane(d.id);
      })
      .on('keydown', (event, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          self.onToggleLane(d.id);
        }
      });

    labelGroups
      .append('rect')
      .attr('class', 'lane-label-hit')
      .attr('x', 0)
      .attr('y', 0)
      .attr('width', this.labelWidth)
      .attr('height', (d) => d.height);

    labelGroups
      .append('text')
      .attr('class', 'lane-chevron')
      .attr('x', isCompact ? 6 : 11)
      .attr('y', (d) => d.height / 2 + (d.isCollapsed ? 4 : -2))
      .text((d) => (d.isCollapsed ? '▸' : '▾'));

    labelGroups
      .append('text')
      .attr('class', 'lane-title')
      .attr('x', isCompact ? 17 : 24)
      .attr('y', (d) => d.height / 2 + (d.isCollapsed ? 4 : -2))
      .text((d) => (isCompact ? d.shortLabel : d.label));

    labelGroups
      .filter((d) => !d.isCollapsed)
      .append('text')
      .attr('class', 'lane-count')
      .attr('x', isCompact ? 17 : 24)
      .attr('y', (d) => d.height / 2 + 14)
      .text((d) => {
        const filtered = self._getFilteredLaneCount(d.id);
        if (self.activeSchools) {
          return `${filtered} / ${d.count} düşünür`;
        }
        return `${d.count} düşünür`;
      });

    // Şerit sonu ayırıcı çizgileri başlık üstüne
    labelGroups
      .append('line')
      .attr('class', 'lane-divider')
      .attr('x1', 0)
      .attr('x2', this.labelWidth)
      .attr('y1', (d) => d.height)
      .attr('y2', (d) => d.height);

    // Yapışkan eksen arka planı ve sol köşe etiketi
    this.axisLayer.selectAll('.axis-chrome').remove();
    this.axisLayer
      .insert('rect', ':first-child')
      .attr('class', 'axis-bg axis-chrome')
      .attr('x', 0)
      .attr('y', 0)
      .attr('width', this.width)
      .attr('height', this.axisHeight);

    this.axisLayer
      .append('line')
      .attr('class', 'axis-corner-divider axis-chrome')
      .attr('x1', this.labelWidth)
      .attr('x2', this.labelWidth)
      .attr('y1', 0)
      .attr('y2', this.axisHeight);

    this.axisLayer
      .append('text')
      .attr('class', 'axis-corner-label axis-chrome')
      .attr('x', isCompact ? 8 : 14)
      .attr('y', this.axisHeight - 13)
      .text(isCompact ? 'Bölge' : 'Gelenek / Bölge');
  }

  _renderDynamic() {
    this._renderAxisAndGrid();
    this._renderEventMarkers();
    this._renderThinkers();
    this._renderCollapsedDots();
    this._renderIdeaRiver();
    this._renderArrows();
    this._updateThinkerFocusClasses();
    this._renderThinkerLabels();
    this._renderCursor();

    this.onViewportChange({
      domain: this.xScale.domain(),
      scale: this.currentTransform.k,
      cursorVisibility: this._cursorVisibility
    });
  }

  _renderCursor() {
    if (!this.timeCursor) return;
    this._cursorVisibility = this.timeCursor.render(this.xScale, {
      axisHeight: this.axisHeight,
      bodyHeight: this.bodyHeight,
      labelWidth: this.labelWidth,
      width: this.width,
      panelReservedRight: this.panelReservedRight
    });
  }

  _renderEventMarkers() {
    const self = this;
    const sorted = this.events
      .slice()
      .sort((a, b) => a.year - b.year)
      .filter((e) => {
        const x = this.xScale(e.year);
        return x >= this.labelWidth + 4 && x <= this.width - 4;
      });

    const visibleEvents = [];
    let lastPlacedX = -Infinity;
    for (const ev of sorted) {
      const x = this.xScale(ev.year);
      const isNearCursor = this.cursorYear !== null && Math.abs(ev.year - this.cursorYear) <= 10;
      if (x - lastPlacedX >= 11 || isNearCursor) {
        visibleEvents.push(ev);
        lastPlacedX = x;
      }
    }

    const markers = this.eventsLayer
      .selectAll('g.event-marker')
      .data(visibleEvents, (d) => d.id);

    const enter = markers
      .enter()
      .append('g')
      .attr('class', 'event-marker')
      .on('mouseenter', (event, d) => {
        self._showEventTooltip(event, d);
      })
      .on('mousemove', (event) => {
        self._positionTooltip(event);
      })
      .on('mouseleave', () => {
        self._hideTooltip();
      })
      .on('click', (event, d) => {
        event.stopPropagation();
        self.onEventClick(d.year);
      });

    enter
      .append('path')
      .attr('class', 'event-diamond')
      .attr('d', 'M 0,-4.5 L 4.5,0 L 0,4.5 L -4.5,0 Z');

    enter
      .append('circle')
      .attr('class', 'event-hit')
      .attr('r', 9);

    enter
      .merge(markers)
      .attr('transform', (d) => `translate(${this.xScale(d.year)}, ${this.axisHeight - 5})`)
      .classed('is-active', (d) => this.cursorYear !== null && Math.abs(d.year - this.cursorYear) <= 10);

    markers.exit().remove();
  }

  _renderArrows() {
    if (!this.arrowLayer) return;
    this.arrowLayer.render(this.nodePositions, {
      arrowMode: this.arrowMode,
      hoveredThinkerId: this.hoveredThinkerId,
      selectedChain: this.selectedChain,
      cursorActive: this.cursorYear !== null,
      ideaNodeIds: this.ideaNodeIds,
      activeSchools: this.activeSchools,
      collapsedLanes: this.collapsedLanes
    });
  }

  _renderIdeaRiver() {
    if (!this.riverLayer) return;
    if (!this.ideaNodeIds || this.ideaNodeIds.size < 2) {
      this.riverLayer.selectAll('*').remove();
      return;
    }

    const points = this.thinkers
      .filter((t) => this.ideaNodeIds.has(t.id) && this.nodePositions.has(t.id))
      .slice()
      .sort((a, b) => a.birth - b.birth)
      .map((t) => {
        const pos = this.nodePositions.get(t.id);
        return [(pos.x1 + pos.x2) / 2, pos.cy];
      });

    if (points.length < 2) {
      this.riverLayer.selectAll('*').remove();
      return;
    }

    const lineGen = d3.line().curve(d3.curveCatmullRom.alpha(0.5));
    const dPath = lineGen(points);

    const ribbon = this.riverLayer.selectAll('path.idea-river-ribbon').data([dPath]);
    ribbon
      .enter()
      .append('path')
      .attr('class', 'idea-river-ribbon')
      .merge(ribbon)
      .attr('d', (d) => d)
      .classed('is-muted', Boolean(this.selectedChain));
    ribbon.exit().remove();
  }

  setArrowMode(mode) {
    this.arrowMode = mode;
    this._renderArrows();
  }

  setCursorYear(year) {
    this.cursorYear = year === null || year === undefined ? null : Math.round(year);
    if (this.timeCursor) {
      this.timeCursor.setYear(this.cursorYear);
    }
    this._renderEventMarkers();
    this._renderArrows();
    this._updateThinkerFocusClasses();
    this._renderThinkerLabels();
    this._renderCursor();
    this.onViewportChange({
      domain: this.xScale.domain(),
      scale: this.currentTransform.k,
      cursorVisibility: this._cursorVisibility
    });
  }

  setActiveIdea(ideaId) {
    this.activeIdea = ideaId || null;
    if (!this.activeIdea) {
      this.ideaNodeIds = null;
      this._renderIdeaRiver();
      this._renderArrows();
      this._updateThinkerFocusClasses();
      this._renderThinkerLabels();
      return { count: 0, edgeCount: 0 };
    }

    const matches = new Set();
    for (const t of this.thinkers) {
      if (Array.isArray(t.themes) && t.themes.includes(this.activeIdea)) {
        matches.add(t.id);
      }
    }
    this.ideaNodeIds = matches;

    let edgeCount = 0;
    for (const e of this.graph.edges) {
      if (matches.has(e.from) && matches.has(e.to)) {
        edgeCount += 1;
      }
    }

    this._renderIdeaRiver();
    this._renderArrows();
    this._updateThinkerFocusClasses();
    this._renderThinkerLabels();
    return { count: matches.size, edgeCount };
  }

  setActiveSchools(schoolIds) {
    this.activeSchools = schoolIds && schoolIds.length > 0 ? new Set(schoolIds) : null;
    this._renderStatic();
    this._renderCollapsedDots();
    this._renderArrows();
    this._updateThinkerFocusClasses();
    this._renderThinkerLabels();
  }

  setCollapsedLanes(laneIds) {
    this.collapsedLanes = new Set(laneIds || []);
    this.resize();
  }

  getVisibleMidYear() {
    const visibleRight = Math.max(this.labelWidth + 40, this.width - this.panelReservedRight);
    const midX = (this.labelWidth + visibleRight) / 2;
    return Math.round(this.xScale.invert(midX));
  }

  setHoveredThinker(id) {
    this.hoveredThinkerId = id;
    if (!this.selectedChain) {
      this._renderArrows();
    }
    this._updateThinkerFocusClasses();
    this._renderThinkerLabels();
  }

  setSelectedThinker(id) {
    this.selectedThinkerId = id || null;
    this.selectedChain = id ? computeInfluenceChain(id, this.graph) : null;
    this._renderIdeaRiver();
    this._renderArrows();
    this._updateThinkerFocusClasses();
    this._renderThinkerLabels();
    return this.selectedChain;
  }

  _matchesFocusState(d) {
    if (this.selectedChain) {
      return this.selectedChain.directNodeIds.has(d.id) || d.id === this.selectedChain.rootId;
    }
    if (d.id === this.hoveredThinkerId) return true;
    if (this.cursorYear !== null && this.ideaNodeIds) {
      return d.birth <= this.cursorYear && d.endYear >= this.cursorYear && this.ideaNodeIds.has(d.id);
    }
    if (this.cursorYear !== null) {
      return d.birth <= this.cursorYear && d.endYear >= this.cursorYear;
    }
    if (this.ideaNodeIds) {
      return this.ideaNodeIds.has(d.id);
    }
    return false;
  }

  _isNodeDimmed(d) {
    if (this.selectedChain) return !this.selectedChain.allNodeIds.has(d.id);
    const schoolOk = !this.activeSchools || this.activeSchools.has(d.school);
    if (this.cursorYear !== null && this.ideaNodeIds) {
      return !this.ideaNodeIds.has(d.id) || !schoolOk;
    }
    if (this.cursorYear !== null) {
      const alive = d.birth <= this.cursorYear && d.endYear >= this.cursorYear;
      return !alive || !schoolOk;
    }
    if (this.ideaNodeIds) {
      return !this.ideaNodeIds.has(d.id) || !schoolOk;
    }
    if (this.activeSchools) {
      return !schoolOk;
    }
    if (this.hoveredThinkerId) {
      if (d.id === this.hoveredThinkerId) return false;
      for (const e of this.graph.parentsMap.get(this.hoveredThinkerId) || []) {
        if (e.from === d.id) return false;
      }
      for (const e of this.graph.childrenMap.get(this.hoveredThinkerId) || []) {
        if (e.to === d.id) return false;
      }
      return true;
    }
    return false;
  }

  _updateThinkerFocusClasses() {
    const chain = this.selectedChain;
    const ideaIds = this.ideaNodeIds;
    const schools = this.activeSchools;
    const y = this.cursorYear;

    if (chain) {
      this.barsLayer
        .selectAll('g.thinker-node')
        .classed('is-contemporary', false)
        .classed('is-idea-match', false)
        .classed('is-idea-context', false)
        .classed('is-selected', (d) => d.id === chain.rootId)
        .classed('is-connected', (d) => chain.directNodeIds.has(d.id))
        .classed('is-chain-indirect', (d) => chain.indirectNodeIds.has(d.id))
        .classed('is-dimmed', (d) => !chain.allNodeIds.has(d.id));
    } else if (y !== null && ideaIds) {
      this.barsLayer
        .selectAll('g.thinker-node')
        .classed('is-selected', false)
        .classed('is-connected', false)
        .classed('is-chain-indirect', false)
        .classed('is-contemporary', (d) => d.birth <= y && d.endYear >= y && ideaIds.has(d.id) && (!schools || schools.has(d.school)))
        .classed('is-idea-match', (d) => d.birth <= y && d.endYear >= y && ideaIds.has(d.id) && (!schools || schools.has(d.school)))
        .classed('is-idea-context', (d) => !(d.birth <= y && d.endYear >= y) && ideaIds.has(d.id) && (!schools || schools.has(d.school)))
        .classed('is-dimmed', (d) => !ideaIds.has(d.id) || (schools ? !schools.has(d.school) : false));
    } else if (y !== null) {
      this.barsLayer
        .selectAll('g.thinker-node')
        .classed('is-selected', false)
        .classed('is-connected', false)
        .classed('is-chain-indirect', false)
        .classed('is-idea-match', false)
        .classed('is-idea-context', false)
        .classed('is-contemporary', (d) => d.birth <= y && d.endYear >= y && (!schools || schools.has(d.school)))
        .classed('is-dimmed', (d) => !(d.birth <= y && d.endYear >= y) || (schools ? !schools.has(d.school) : false));
    } else if (ideaIds) {
      this.barsLayer
        .selectAll('g.thinker-node')
        .classed('is-selected', false)
        .classed('is-connected', false)
        .classed('is-chain-indirect', false)
        .classed('is-contemporary', false)
        .classed('is-idea-context', false)
        .classed('is-idea-match', (d) => ideaIds.has(d.id) && (!schools || schools.has(d.school)))
        .classed('is-dimmed', (d) => !ideaIds.has(d.id) || (schools ? !schools.has(d.school) : false));
    } else if (schools) {
      const hovered = this.hoveredThinkerId;
      this.barsLayer
        .selectAll('g.thinker-node')
        .classed('is-selected', false)
        .classed('is-connected', (d) => d.id === hovered)
        .classed('is-chain-indirect', false)
        .classed('is-contemporary', false)
        .classed('is-idea-match', false)
        .classed('is-idea-context', false)
        .classed('is-dimmed', (d) => !schools.has(d.school) && d.id !== hovered);
    } else {
      const hovered = this.hoveredThinkerId;
      if (!hovered) {
        this.barsLayer
          .selectAll('g.thinker-node')
          .classed('is-selected', false)
          .classed('is-connected', false)
          .classed('is-chain-indirect', false)
          .classed('is-contemporary', false)
          .classed('is-idea-match', false)
          .classed('is-idea-context', false)
          .classed('is-dimmed', false);
      } else {
        const connected = new Set([hovered]);
        for (const e of this.graph.parentsMap.get(hovered) || []) connected.add(e.from);
        for (const e of this.graph.childrenMap.get(hovered) || []) connected.add(e.to);

        this.barsLayer
          .selectAll('g.thinker-node')
          .classed('is-selected', false)
          .classed('is-chain-indirect', false)
          .classed('is-contemporary', false)
          .classed('is-idea-match', false)
          .classed('is-idea-context', false)
          .classed('is-connected', (d) => connected.has(d.id))
          .classed('is-dimmed', (d) => !connected.has(d.id));
      }
    }

    // Daraltılmış şerit noktalarında aynı vurgulamayı uygula
    this.collapsedDotsLayer
      .selectAll('circle.lane-collapsed-dot')
      .classed('is-dimmed', (d) => this._isNodeDimmed(d));
  }

  /**
   * Açık sağ paneli hesaba katarak belirtilen yıl aralığına yakınlaştırır.
   * @param {[number, number]} domain
   * @param {boolean} animate
   */
  zoomToDomain(domain, animate = true) {
    const [d0, d1] = domain;
    const x0 = this.baseXScale(d0);
    const x1 = this.baseXScale(d1);
    const span = Math.max(10, x1 - x0);
    const chartWidth = Math.max(100, this.width - this.labelWidth - 32);
    const scale = Math.min(28, Math.max(1, chartWidth / span));
    const midBaseX = (x0 + x1) / 2;
    const chartCenterX = this.labelWidth + 14 + chartWidth / 2;
    const tx = chartCenterX - midBaseX * scale;

    const target = d3.zoomIdentity.translate(tx, 0).scale(scale);
    if (animate) {
      this.viewportSel.transition().duration(460).ease(d3.easeCubicOut).call(this.zoom.transform, target);
    } else {
      this.viewportSel.call(this.zoom.transform, target);
    }
  }

  /**
   * Düşünürü engelsiz tuval alanında (açık panelin solunda) akıcı biçimde ortalar.
   * @param {string} id
   */
  focusThinker(id) {
    const thinker = this.graph.thinkersById.get(id);
    if (!thinker) return;
    const midYear = (thinker.birth + thinker.endYear) / 2;
    const span = Math.max(280, (thinker.endYear - thinker.birth) * 5.2);
    this._centerYearWithSpan(midYear, span, true);
    this._scrollLaneIntoView(thinker.lane);
  }

  /**
   * Seçili düşünür mevcut görünür pencerenin dışındaysa onu engelsiz alana getirir.
   * @param {string} id
   */
  ensureThinkerVisible(id) {
    const thinker = this.graph.thinkersById.get(id);
    if (!thinker) return;
    const x1 = this.xScale(thinker.birth);
    const x2 = this.xScale(thinker.endYear);
    const visibleLeft = this.labelWidth + 20;
    const visibleRight = Math.max(visibleLeft + 80, this.width - this.panelReservedRight - 20);

    if (x2 < visibleLeft || x1 > visibleRight) {
      const midYear = (thinker.birth + thinker.endYear) / 2;
      const span = Math.max(260, (thinker.endYear - thinker.birth) * 4.5);
      this._centerYearWithSpan(midYear, span, true);
    }
    this._scrollLaneIntoView(thinker.lane);
  }

  /**
   * Mevcut zoom ölçeğini koruyarak (veya hafifçe yakınlaştırarak) verilen yılı engelsiz alanda ortalar.
   * @param {number} year
   */
  panToYear(year) {
    const currentDomain = this.xScale.domain();
    const currentSpan = currentDomain[1] - currentDomain[0];
    const targetSpan = this.currentTransform.k < 1.5 ? Math.min(currentSpan, 900) : currentSpan;
    this._centerYearWithSpan(year, targetSpan, true);
  }

  /**
   * Verilen yıl açık panelin altında veya görünüm dışında kalıyorsa engelsiz alana getirir.
   * @param {number} year
   */
  ensureYearVisible(year) {
    const x = this.xScale(year);
    const visibleLeft = this.labelWidth + 44;
    const visibleRight = Math.max(visibleLeft + 80, this.width - this.panelReservedRight - 44);
    if (x < visibleLeft || x > visibleRight) {
      const currentDomain = this.xScale.domain();
      const currentSpan = currentDomain[1] - currentDomain[0];
      const targetSpan = this.currentTransform.k < 1.35 ? Math.min(currentSpan, 1450) : currentSpan;
      this._centerYearWithSpan(year, targetSpan, true);
    }
  }

  _centerYearWithSpan(midYear, span, animate = true) {
    const usableRight = Math.max(this.labelWidth + 100, this.width - this.panelReservedRight);
    const usableWidth = usableRight - this.labelWidth - 28;
    const fullWidth = Math.max(100, this.width - this.labelWidth - 32);
    const desiredScale = Math.min(28, Math.max(1, (TIME_DOMAIN[1] - TIME_DOMAIN[0]) / span * (usableWidth / fullWidth)));
    const midBaseX = this.baseXScale(midYear);
    const centerScreenX = this.labelWidth + 14 + usableWidth / 2;
    const tx = centerScreenX - midBaseX * desiredScale;

    const target = d3.zoomIdentity.translate(tx, 0).scale(desiredScale);
    if (animate) {
      this.viewportSel.transition().duration(420).ease(d3.easeCubicOut).call(this.zoom.transform, target);
    } else {
      this.viewportSel.call(this.zoom.transform, target);
    }
  }

  _scrollLaneIntoView(laneId) {
    const box = this.laneBoxes.get(laneId);
    if (!box) return;
    const top = this.scrollEl.scrollTop;
    const viewH = this.scrollEl.clientHeight;
    if (box.y < top) {
      this.scrollEl.scrollTo({ top: Math.max(0, box.y - 12), behavior: 'smooth' });
    } else if (box.y + box.height > top + viewH) {
      this.scrollEl.scrollTo({ top: Math.max(0, box.y + box.height - viewH + 12), behavior: 'smooth' });
    }
  }

  _renderAxisAndGrid() {
    const visibleWidth = Math.max(200, this.width - this.labelWidth);
    const desiredTicks = Math.max(4, Math.floor(visibleWidth / 110));
    const ticks = this.xScale
      .ticks(desiredTicks)
      .filter((d) => {
        const x = this.xScale(d);
        return x >= this.labelWidth + 2 && x <= this.width - 2;
      });

    // Dikey kılavuz çizgileri (gövde SVG)
    const grid = this.gridLayer.selectAll('line.grid-line').data(ticks, (d) => d);
    grid
      .enter()
      .append('line')
      .attr('class', (d) => `grid-line ${d % 500 === 0 || d === 0 ? 'is-major' : ''}`)
      .merge(grid)
      .attr('x1', (d) => this.xScale(d))
      .attr('x2', (d) => this.xScale(d))
      .attr('y1', 0)
      .attr('y2', this.bodyHeight);
    grid.exit().remove();

    // Üst eksen tick'leri (yapışkan eksen SVG)
    const tickSel = this.axisLayer.selectAll('g.axis-tick').data(ticks, (d) => d);
    const tickEnter = tickSel.enter().append('g').attr('class', 'axis-tick');
    tickEnter.append('line').attr('class', 'axis-tick-line');
    tickEnter.append('text').attr('class', 'axis-tick-label');

    const tickMerged = tickEnter.merge(tickSel);
    tickMerged.attr('transform', (d) => `translate(${this.xScale(d)}, 0)`);
    tickMerged.select('.axis-tick-line').attr('y1', this.axisHeight - 6).attr('y2', this.axisHeight);
    tickMerged
      .select('.axis-tick-label')
      .attr('y', this.axisHeight - 13)
      .text((d) => formatYear(d));

    tickSel.exit().remove();
  }

  _renderThinkers() {
    const self = this;
    const expandedThinkers = this.thinkers.filter((t) => !this.laneBoxes.get(t.lane)?.isCollapsed);
    const nodes = this.barsLayer.selectAll('g.thinker-node').data(expandedThinkers, (d) => d.id);

    const enter = nodes
      .enter()
      .append('g')
      .attr('class', 'thinker-node')
      .attr('tabindex', '0')
      .attr('role', 'button')
      .attr('aria-label', (d) => `${d.name}, ${formatLifespan(d)}`)
      .on('mouseenter', (event, d) => {
        self.onHover(d.id);
        self._showTooltip(event, d);
      })
      .on('mousemove', (event) => {
        self._positionTooltip(event);
      })
      .on('mouseleave', () => {
        self.onHover(null);
        self._hideTooltip();
      })
      .on('click', (event, d) => {
        event.stopPropagation();
        self.onSelect(d.id);
      })
      .on('keydown', (event, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          self.onSelect(d.id);
        }
      });

    enter.append('rect').attr('class', 'thinker-bar');
    enter.append('path').attr('class', 'thinker-circa-wing');
    enter.append('path').attr('class', 'thinker-living-cap');
    enter.append('text').attr('class', 'thinker-label');

    const merged = enter.merge(nodes);
    this.nodePositions.clear();

    // Daraltılmış şerit düğümleri için pozisyon kaydını önce doldur (köprü okları kopmasın)
    for (const d of this.thinkers) {
      const box = this.laneBoxes.get(d.lane);
      if (box?.isCollapsed) {
        const cx = this.xScale((d.birth + d.endYear) / 2);
        this.nodePositions.set(d.id, {
          x1: cx,
          x2: cx,
          cy: box.y + box.height / 2,
          lane: d.lane,
          school: d.school
        });
      }
    }

    merged.each(function (d) {
      const g = d3.select(this);
      const box = self.laneBoxes.get(d.lane);
      const rowStep = box.rowStep;
      const barH = Math.min(self.barHeight, Math.max(12, rowStep - 7));
      const y = box.y + LANE_PAD_Y + d.row * rowStep + (rowStep - barH) / 2;

      const x1 = self.xScale(d.birth);
      const x2Raw = self.xScale(d.endYear);
      const barW = Math.max(self.minBarWidth, x2Raw - x1);
      const color = getSchoolColor(d.school);

      self.nodePositions.set(d.id, {
        x1,
        x2: x1 + barW,
        cy: y + barH / 2,
        barY: y,
        barH,
        lane: d.lane,
        school: d.school
      });

      g.select('.thinker-bar')
        .attr('x', x1)
        .attr('y', y)
        .attr('width', barW)
        .attr('height', barH)
        .attr('fill', color);

      const circaPath = d.circa
        ? `M ${x1 - 5} ${y + 1} H ${x1 + 2} M ${x1 - 5} ${y + barH - 1} H ${x1 + 2} ` +
          `M ${x1 + barW - 2} ${y + 1} H ${x1 + barW + 5} M ${x1 + barW - 2} ${y + barH - 1} H ${x1 + barW + 5}`
        : '';
      g.select('.thinker-circa-wing').attr('d', circaPath).attr('stroke', color);

      const isLiving = d.death === null || d.death === undefined;
      const livingPath = isLiving
        ? `M ${x1 + barW + 2} ${y + 3} L ${x1 + barW + 7} ${y + barH / 2} L ${x1 + barW + 2} ${y + barH - 3}`
        : '';
      g.select('.thinker-living-cap').attr('d', livingPath).attr('stroke', color);
    });

    nodes.exit().remove();
  }

  _renderCollapsedDots() {
    const self = this;
    const collapsedThinkers = this.thinkers.filter((t) => this.laneBoxes.get(t.lane)?.isCollapsed);

    const dots = this.collapsedDotsLayer
      .selectAll('circle.lane-collapsed-dot')
      .data(collapsedThinkers, (d) => d.id);

    const enter = dots
      .enter()
      .append('circle')
      .attr('class', 'lane-collapsed-dot')
      .attr('r', 4.5)
      .on('mouseenter', (event, d) => {
        self.onHover(d.id);
        self._showTooltip(event, d);
      })
      .on('mousemove', (event) => {
        self._positionTooltip(event);
      })
      .on('mouseleave', () => {
        self.onHover(null);
        self._hideTooltip();
      })
      .on('click', (event, d) => {
        event.stopPropagation();
        self.onSelect(d.id);
      });

    enter
      .merge(dots)
      .attr('cx', (d) => this.xScale((d.birth + d.endYear) / 2))
      .attr('cy', (d) => {
        const box = this.laneBoxes.get(d.lane);
        return box.y + box.height / 2;
      })
      .attr('fill', (d) => getSchoolColor(d.school))
      .classed('is-dimmed', (d) => this._isNodeDimmed(d));

    dots.exit().remove();
  }

  /**
   * Satır bazlı çakışmasız akıllı etiket yerleşimi:
   * tam ad -> kısa ad; iç -> sağ -> sol -> öncelikli halo fallback.
   */
  _renderThinkerLabels() {
    const self = this;
    const rows = new Map();

    for (const d of this.thinkers) {
      const box = this.laneBoxes.get(d.lane);
      if (box?.isCollapsed) continue;
      const key = `${d.lane}:${d.row}`;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(d);
    }

    const labelSpecs = new Map();

    for (const items of rows.values()) {
      let lastLabelRightX = this.labelWidth + 6;

      for (let i = 0; i < items.length; i++) {
        const d = items[i];
        const pos = this.nodePositions.get(d.id);
        if (!pos) continue;

        const barW = pos.x2 - pos.x1;
        const isLiving = d.death === null || d.death === undefined;
        const isPrioritized = this._matchesFocusState(d);
        const isDimmed = this._isNodeDimmed(d);

        // Görünür alanın tamamen dışındaki düğümleri atla
        if (pos.x2 < this.labelWidth - 80 || pos.x1 > this.width + 80) {
          labelSpecs.set(d.id, { visible: false });
          continue;
        }

        const shortName = getShortLabel(d.name);
        const candidates = shortName && shortName !== d.name ? [d.name, shortName] : [d.name];

        const nextPos = i < items.length - 1 ? this.nodePositions.get(items[i + 1].id) : null;
        const prevPos = i > 0 ? this.nodePositions.get(items[i - 1].id) : null;

        const rightEdge = Math.min(nextPos ? nextPos.x1 - 5 : Infinity, this.width - 6);
        const leftEdge = Math.max(prevPos ? prevPos.x2 + 5 : this.labelWidth + 6, this.labelWidth + 6, lastLabelRightX + 6);

        let placed = null;
        const laneBox = this.laneBoxes.get(d.lane);
        const laneToneCls = laneBox && laneBox.index % 2 === 0 ? 'is-lane-even' : 'is-lane-odd';

        // Çubuk içi (normal 11px)
        for (const text of candidates) {
          const textW = this._measureLabelWidth(text);
          if (barW >= textW + 10) {
            placed = {
              visible: true,
              text,
              x: pos.x1 + 7,
              y: pos.barY + pos.barH / 2 + 4,
              anchor: 'start',
              cls: 'thinker-label is-inside'
            };
            lastLabelRightX = Math.max(lastLabelRightX, pos.x2);
            break;
          }
        }

        // Çubuk içi (sıkı 9.4px — Herakleitos/Parmenides gibi tam sınırda kalan barlar için)
        if (!placed && barW >= 44) {
          for (const text of candidates) {
            const compactW = this._measureLabelWidth(text) * 0.84;
            if (barW >= compactW + 6) {
              placed = {
                visible: true,
                text,
                x: pos.x1 + 4,
                y: pos.barY + pos.barH / 2 + 3.5,
                anchor: 'start',
                cls: 'thinker-label is-inside is-compact'
              };
              lastLabelRightX = Math.max(lastLabelRightX, pos.x2);
              break;
            }
          }
        }

        // Sağ dış
        if (!placed && !isDimmed) {
          for (const text of candidates) {
            const textW = this._measureLabelWidth(text);
            const labelX = pos.x2 + (isLiving ? 11 : 6);
            if (labelX + textW <= rightEdge) {
              placed = {
                visible: true,
                text,
                x: labelX,
                y: pos.barY + pos.barH / 2 + 4,
                anchor: 'start',
                cls: `thinker-label is-outside ${laneToneCls}${isPrioritized ? ' is-halo' : ''}`
              };
              lastLabelRightX = Math.max(lastLabelRightX, labelX + textW);
              break;
            }
          }
        }

        // Sol dış (satırdaki herhangi bir düşünür için)
        if (!placed && !isDimmed) {
          for (const text of candidates) {
            const textW = this._measureLabelWidth(text);
            const labelRight = pos.x1 - (d.circa ? 8 : 6);
            if (labelRight - textW >= leftEdge) {
              placed = {
                visible: true,
                text,
                x: labelRight,
                y: pos.barY + pos.barH / 2 + 4,
                anchor: 'end',
                cls: `thinker-label is-outside ${laneToneCls}${isPrioritized ? ' is-halo' : ''}`
              };
              lastLabelRightX = Math.max(lastLabelRightX, pos.x2);
              break;
            }
          }
        }

        // Öncelikli düşünürlerde (seçili, hover, fikir izi, çağdaş) asla isimsiz bırakma
        if (!placed && isPrioritized) {
          const fallbackText = shortName || d.name;
          const textW = this._measureLabelWidth(fallbackText);
          const rightX = pos.x2 + (isLiving ? 11 : 6);
          if (rightX + textW <= this.width - 8) {
            placed = {
              visible: true,
              text: fallbackText,
              x: rightX,
              y: pos.barY + pos.barH / 2 + 4,
              anchor: 'start',
              cls: `thinker-label is-outside ${laneToneCls} is-halo`
            };
          } else {
            const leftX = Math.max(this.labelWidth + 6 + textW, pos.x1 - (d.circa ? 8 : 6));
            placed = {
              visible: true,
              text: fallbackText,
              x: leftX,
              y: pos.barY + pos.barH / 2 + 4,
              anchor: 'end',
              cls: `thinker-label is-outside ${laneToneCls} is-halo`
            };
          }
          lastLabelRightX = Math.max(lastLabelRightX, pos.x2);
        }

        if (!placed) {
          lastLabelRightX = Math.max(lastLabelRightX, pos.x2);
          labelSpecs.set(d.id, { visible: false });
        } else {
          labelSpecs.set(d.id, placed);
        }
      }
    }

    this.barsLayer.selectAll('g.thinker-node').each(function (d) {
      const spec = labelSpecs.get(d.id);
      const labelEl = d3.select(this).select('.thinker-label');
      if (!spec || !spec.visible) {
        labelEl.attr('visibility', 'hidden');
        return;
      }
      labelEl
        .text(spec.text)
        .attr('class', spec.cls)
        .attr('text-anchor', spec.anchor)
        .attr('x', spec.x)
        .attr('y', spec.y)
        .attr('visibility', 'visible');

      if (self.selectedThinkerId === d.id || self.hoveredThinkerId === d.id) {
        d3.select(this).raise();
      }
    });
  }

  _showTooltip(event, d) {
    if (!this.tooltipEl) return;
    const school = SCHOOLS[d.school];
    const schoolLabel = school ? school.label : d.school;
    const circaNote = d.circa ? ' · yaklaşık tarih' : '';

    this.tooltipEl.innerHTML = `
      <div class="tooltip-name">${escapeHtml(d.name)}</div>
      <div class="tooltip-years">${escapeHtml(formatLifespan(d))}</div>
      <div class="tooltip-meta">${escapeHtml(d.place)}${escapeHtml(circaNote)}</div>
      <div class="tooltip-school">
        <span class="tooltip-swatch" style="background:${getSchoolColor(d.school)}"></span>
        <span>${escapeHtml(schoolLabel)}</span>
      </div>
    `;
    this.tooltipEl.hidden = false;
    this._positionTooltip(event);
  }

  _showEdgeTooltip(event, edge) {
    if (!this.tooltipEl) return;
    const badge = edge.crossLane ? 'Şeritler arası köprü' : 'Aynı gelenek içi etki';
    this.tooltipEl.innerHTML = `
      <div class="tooltip-name">${escapeHtml(edge.fromName)} → ${escapeHtml(edge.toName)}</div>
      <div class="tooltip-years">${escapeHtml(badge)}</div>
      <div class="tooltip-meta">${escapeHtml(edge.note)}</div>
    `;
    this.tooltipEl.hidden = false;
    this._positionTooltip(event);
  }

  _showEventTooltip(event, item) {
    if (!this.tooltipEl) return;
    const prefix = item.circa ? '~' : '';
    this.tooltipEl.innerHTML = `
      <div class="tooltip-years">${escapeHtml(prefix + formatYear(item.year))} · Tarihsel Olay</div>
      <div class="tooltip-name">${escapeHtml(item.title)}</div>
      <div class="tooltip-meta">${escapeHtml(item.summary)}</div>
    `;
    this.tooltipEl.hidden = false;
    this._positionTooltip(event);
  }

  _positionTooltip(event) {
    if (!this.tooltipEl || this.tooltipEl.hidden) return;
    const wsRect = this.container.getBoundingClientRect();
    const tipRect = this.tooltipEl.getBoundingClientRect();

    let left = event.clientX - wsRect.left + 14;
    let top = event.clientY - wsRect.top + 14;

    if (left + tipRect.width > wsRect.width - 12) {
      left = event.clientX - wsRect.left - tipRect.width - 14;
    }
    if (top + tipRect.height > wsRect.height - 12) {
      top = event.clientY - wsRect.top - tipRect.height - 14;
    }

    this.tooltipEl.style.left = `${Math.max(8, left)}px`;
    this.tooltipEl.style.top = `${Math.max(8, top)}px`;
  }

  _hideTooltip() {
    if (this.tooltipEl) {
      this.tooltipEl.hidden = true;
    }
  }

  /**
   * Mevcut görünüm merkezine göre yakınlaştırır veya uzaklaştırır.
   * @param {number} factor
   */
  zoomBy(factor) {
    const centerRight = Math.max(this.labelWidth + 60, this.width - this.panelReservedRight);
    const centerX = (this.labelWidth + centerRight) / 2;
    this.viewportSel.transition().duration(220).call(this.zoom.scaleBy, factor, [centerX, 0]);
  }

  /**
   * Tüm zaman aralığına sıfırlar.
   */
  resetZoom() {
    this.viewportSel.transition().duration(420).ease(d3.easeCubicOut).call(this.zoom.transform, d3.zoomIdentity);
  }
}
