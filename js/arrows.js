/**
 * Düşünce Nehri — Kavisli etki okları ve şeritler arası köprü katmanı
 */

/**
 * SVG <defs> içine ok ucu marker'larını ekler.
 * @param {d3.Selection} defs
 */
export function initArrowMarkers(defs) {
  const specs = [
    { id: 'arrow-bridge', className: 'arrow-marker-bridge', size: 6 },
    { id: 'arrow-same', className: 'arrow-marker-same', size: 5 },
    { id: 'arrow-indirect', className: 'arrow-marker-indirect', size: 6 },
    { id: 'arrow-river', className: 'arrow-marker-river', size: 7 },
    { id: 'arrow-highlight', className: 'arrow-marker-highlight', size: 7 }
  ];

  for (const spec of specs) {
    defs
      .append('marker')
      .attr('id', spec.id)
      .attr('viewBox', '0 -4 8 8')
      .attr('refX', 7)
      .attr('refY', 0)
      .attr('markerWidth', spec.size)
      .attr('markerHeight', spec.size)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M 0,-3.2 L 7.5,0 L 0,3.2 Z')
      .attr('class', spec.className);
  }
}

/**
 * İki düşünür çubuğu arasında zarif kavisli Bezier yolu üretir.
 * @param {object} fromPos
 * @param {object} toPos
 * @returns {string}
 */
export function computeArrowPath(fromPos, toPos) {
  const x1 = fromPos.x2;
  const y1 = fromPos.cy;
  const x2 = toPos.x1;
  const y2 = toPos.cy;

  if (fromPos.lane === toPos.lane) {
    const dx = Math.abs(x2 - x1);
    const arc = Math.min(44, Math.max(18, dx * 0.22));
    const dir = y1 <= y2 ? -1 : 1;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2 + dir * arc;
    return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
  }

  const dx = x2 - x1;
  const handle = Math.max(36, Math.abs(dx) * 0.42);
  const cx1 = x1 + (dx >= 0 ? handle : -handle * 0.6);
  const cx2 = x2 - (dx >= 0 ? handle : -handle * 0.6);
  return `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;
}

export class ArrowLayer {
  /**
   * @param {d3.Selection} layer
   * @param {Array} edges
   * @param {object} options
   */
  constructor(layer, edges, options = {}) {
    this.layer = layer;
    this.edges = edges;
    this.onEdgeHover = options.onEdgeHover || (() => {});
    this.onEdgeLeave = options.onEdgeLeave || (() => {});
    this.hoveredEdgeId = null;
  }

  /**
   * Okları güncel düğüm koordinatlarına ve etkileşim durumuna göre çizer.
   * @param {Map} nodePositions
   * @param {object} viewState
   */
  render(nodePositions, viewState = {}) {
    const {
      arrowMode = 'bridges',
      hoveredThinkerId = null,
      selectedChain = null,
      cursorActive = false,
      ideaNodeIds = null,
      activeSchools = null,
      collapsedLanes = new Set()
    } = viewState;
    const self = this;

    const visibleEdges = this.edges.filter((e) => {
      const fromPos = nodePositions.get(e.from);
      const toPos = nodePositions.get(e.to);
      if (!fromPos || !toPos) return false;
      // Daraltılmış şeridin iç oklarını gizle; şeritler arası köprüler merkez çizgiye bağlı kalır
      if (fromPos.lane === toPos.lane && collapsedLanes.has(fromPos.lane)) return false;
      return true;
    });

    const groups = this.layer
      .selectAll('g.influence-edge')
      .data(visibleEdges, (d) => d.id);

    const enter = groups.enter().append('g').attr('class', 'influence-edge');
    enter.append('path').attr('class', 'influence-path');
    enter
      .append('path')
      .attr('class', 'influence-hit')
      .on('mouseenter', function (event, d) {
        self.hoveredEdgeId = d.id;
        d3.select(this.parentNode).raise();
        self.render(nodePositions, viewState);
        self.onEdgeHover(event, d);
      })
      .on('mousemove', (event) => {
        self.onEdgeHover(event, null);
      })
      .on('mouseleave', () => {
        self.hoveredEdgeId = null;
        self.render(nodePositions, viewState);
        self.onEdgeLeave();
      });

    const merged = enter.merge(groups);

    merged.each(function (d) {
      const g = d3.select(this);
      const fromPos = nodePositions.get(d.from);
      const toPos = nodePositions.get(d.to);
      const pathD = computeArrowPath(fromPos, toPos);

      const isEdgeHover = self.hoveredEdgeId === d.id;
      const matchesSchools =
        !activeSchools ||
        (activeSchools.has(fromPos.school) && activeSchools.has(toPos.school));
      const touchesSchools =
        !activeSchools ||
        activeSchools.has(fromPos.school) ||
        activeSchools.has(toPos.school);

      let stateClass = '';
      let markerId = d.crossLane ? 'url(#arrow-bridge)' : 'url(#arrow-same)';

      if (selectedChain) {
        const isDirect = selectedChain.directEdgeIds.has(d.id);
        const isIndirect = selectedChain.indirectEdgeIds.has(d.id);

        if (isDirect || isEdgeHover) {
          stateClass = 'is-highlighted';
          markerId = 'url(#arrow-highlight)';
          g.raise();
        } else if (isIndirect) {
          stateClass = 'is-indirect';
          markerId = 'url(#arrow-indirect)';
        } else {
          stateClass = arrowMode === 'none' ? 'is-hidden' : 'is-dimmed';
        }
      } else if (ideaNodeIds) {
        const inRiver = ideaNodeIds.has(d.from) && ideaNodeIds.has(d.to);
        if (isEdgeHover) {
          stateClass = 'is-highlighted';
          markerId = 'url(#arrow-highlight)';
          g.raise();
        } else if (inRiver) {
          stateClass = 'is-river';
          markerId = 'url(#arrow-river)';
          g.raise();
        } else {
          stateClass = arrowMode === 'none' ? 'is-hidden' : 'is-dimmed';
        }
      } else if (activeSchools) {
        const isThinkerMatch =
          hoveredThinkerId && (d.from === hoveredThinkerId || d.to === hoveredThinkerId);
        if (isEdgeHover || isThinkerMatch) {
          stateClass = 'is-highlighted';
          markerId = 'url(#arrow-highlight)';
          g.raise();
        } else if (arrowMode === 'none') {
          stateClass = 'is-hidden';
        } else if (matchesSchools) {
          stateClass = d.crossLane ? 'is-bridge' : 'is-same';
          g.raise();
        } else if (touchesSchools) {
          stateClass = 'is-faint';
        } else {
          stateClass = 'is-dimmed';
        }
      } else {
        const isThinkerMatch =
          hoveredThinkerId && (d.from === hoveredThinkerId || d.to === hoveredThinkerId);
        const isHighlighted = Boolean(isThinkerMatch || isEdgeHover);
        const hasFocus = Boolean(hoveredThinkerId || self.hoveredEdgeId);

        if (isHighlighted) {
          stateClass = 'is-highlighted';
          markerId = 'url(#arrow-highlight)';
          g.raise();
        } else if (hasFocus || cursorActive) {
          stateClass = arrowMode === 'none' ? 'is-hidden' : 'is-dimmed';
        } else if (arrowMode === 'none') {
          stateClass = 'is-hidden';
        } else if (arrowMode === 'bridges') {
          stateClass = d.crossLane ? 'is-bridge' : 'is-faint';
        } else {
          stateClass = d.crossLane ? 'is-bridge' : 'is-same';
        }
      }

      const hitInteractive =
        stateClass !== 'is-hidden' || Boolean(hoveredThinkerId) || Boolean(selectedChain);

      g.select('.influence-path')
        .attr('d', pathD)
        .attr('class', `influence-path ${stateClass}`)
        .attr('marker-end', stateClass === 'is-hidden' ? null : markerId);

      g.select('.influence-hit')
        .attr('d', pathD)
        .style('pointer-events', hitInteractive ? 'stroke' : 'none');
    });

    groups.exit().remove();
  }
}
