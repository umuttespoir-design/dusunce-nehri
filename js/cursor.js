/**
 * Düşünce Nehri — İki katmanlı (yapışkan eksen rozeti + gövde çizgisi) sürüklenebilir Zaman İmleci
 */

import { TIME_DOMAIN, formatYear } from './config.js';

export class TimeCursor {
  /**
   * @param {d3.Selection} axisCursorLayer
   * @param {d3.Selection} bodyCursorLayer
   * @param {object} options
   */
  constructor(axisCursorLayer, bodyCursorLayer, options = {}) {
    this.axisCursorLayer = axisCursorLayer;
    this.bodyCursorLayer = bodyCursorLayer;
    this.onYearChange = options.onYearChange || (() => {});
    this.year = null;
    this.xScale = null;
    this.metrics = { axisHeight: 42, bodyHeight: 400, labelWidth: 186, width: 800 };

    this._init();
  }

  _init() {
    // Gövde katmanı: tüm şerit yüksekliğince uzanan kesikli çizgi ve geniş sürükleme şeridi
    this.bodyGroup = this.bodyCursorLayer
      .append('g')
      .attr('class', 'time-cursor-group time-cursor-body-group')
      .style('display', 'none');

    this.line = this.bodyGroup
      .append('line')
      .attr('class', 'time-cursor-line');

    this.hitArea = this.bodyGroup
      .append('rect')
      .attr('class', 'time-cursor-hit');

    // Yapışkan eksen katmanı: yıl rozeti + aşağı ok üçgeni
    this.axisGroup = this.axisCursorLayer
      .append('g')
      .attr('class', 'time-cursor-group time-cursor-axis-group')
      .style('display', 'none');

    this.badgeGroup = this.axisGroup
      .append('g')
      .attr('class', 'time-cursor-badge-group');

    this.badgePointer = this.badgeGroup
      .append('path')
      .attr('class', 'time-cursor-badge-pointer');

    this.badgeRect = this.badgeGroup
      .append('rect')
      .attr('class', 'time-cursor-badge')
      .attr('rx', 6)
      .attr('ry', 6)
      .attr('height', 24)
      .attr('y', 6);

    this.badgeText = this.badgeGroup
      .append('text')
      .attr('class', 'time-cursor-badge-text')
      .attr('y', 22);

    const self = this;
    const drag = d3
      .drag()
      .container(function () {
        return this.ownerSVGElement;
      })
      .on('start', (event) => {
        event.sourceEvent?.stopPropagation();
        self.bodyGroup.classed('is-dragging', true);
        self.axisGroup.classed('is-dragging', true);
      })
      .on('drag', (event) => {
        if (!self.xScale) return;
        const minX = self.metrics.labelWidth + 4;
        const maxX = self.metrics.width - 4;
        const clampedX = Math.max(minX, Math.min(maxX, event.x));
        const rawYear = Math.round(self.xScale.invert(clampedX));
        const clampedYear = Math.max(TIME_DOMAIN[0], Math.min(TIME_DOMAIN[1], rawYear));
        if (clampedYear !== self.year) {
          self.year = clampedYear;
          self.render(self.xScale, self.metrics);
          self.onYearChange(clampedYear);
        }
      })
      .on('end', () => {
        self.bodyGroup.classed('is-dragging', false);
        self.axisGroup.classed('is-dragging', false);
      });

    this.hitArea.call(drag);
    this.badgeGroup.call(drag);
  }

  /**
   * İmleç yılını günceller (null ise gizler).
   * @param {number|null} year
   */
  setYear(year) {
    this.year =
      year === null || year === undefined
        ? null
        : Math.max(TIME_DOMAIN[0], Math.min(TIME_DOMAIN[1], Math.round(year)));

    if (this.year === null) {
      this.bodyGroup.style('display', 'none');
      this.axisGroup.style('display', 'none');
      return;
    }

    if (this.xScale) {
      this.render(this.xScale, this.metrics);
    }
  }

  /**
   * Güncel ölçek ve boyutlara göre imleci konumlandırır ve görünürlük bilgisini döndürür.
   * @param {d3.ScaleLinear} xScale
   * @param {object} metrics
   * @returns {{ active: boolean, inBounds: boolean, side: 'inside'|'left'|'right'|'none', x: number, year: number|null }}
   */
  render(xScale, metrics) {
    this.xScale = xScale;
    this.metrics = metrics;

    if (this.year === null) {
      this.bodyGroup.style('display', 'none');
      this.axisGroup.style('display', 'none');
      return { active: false, inBounds: false, side: 'none', x: 0, year: null };
    }

    const x = xScale(this.year);
    const visibleRight = Math.max(metrics.labelWidth + 40, metrics.width - (metrics.panelReservedRight || 0));
    const inBounds = x >= metrics.labelWidth && x <= visibleRight;
    const side = x < metrics.labelWidth ? 'left' : x > visibleRight ? 'right' : 'inside';

    this.bodyGroup.style('display', inBounds ? null : 'none');
    this.axisGroup.style('display', inBounds ? null : 'none');

    if (!inBounds) {
      return { active: true, inBounds: false, side, x, year: this.year };
    }

    this.line
      .attr('x1', x)
      .attr('x2', x)
      .attr('y1', 0)
      .attr('y2', metrics.bodyHeight);

    this.hitArea
      .attr('x', x - 10)
      .attr('y', 0)
      .attr('width', 20)
      .attr('height', Math.max(0, metrics.bodyHeight));

    const label = formatYear(this.year);
    const badgeW = Math.max(54, label.length * 7.2 + 18);
    const clampedBadgeX = Math.max(
      metrics.labelWidth + 4,
      Math.min(visibleRight - badgeW - 4, x - badgeW / 2)
    );

    this.badgeRect
      .attr('x', clampedBadgeX)
      .attr('width', badgeW);

    this.badgeText
      .attr('x', clampedBadgeX + badgeW / 2)
      .text(label);

    const tipX = Math.max(clampedBadgeX + 7, Math.min(clampedBadgeX + badgeW - 7, x));
    this.badgePointer.attr('d', `M ${tipX - 5},29 L ${tipX + 5},29 L ${tipX},35 Z`);

    return { active: true, inBounds: true, side: 'inside', x, year: this.year };
  }
}
