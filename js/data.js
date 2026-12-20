/**
 * Düşünce Nehri — Veri yükleme ve şerit içi çakışmasız satır yerleştirme
 */

import { CURRENT_YEAR } from './config.js';

/**
 * Düşünür verisini JSON dosyasından yükler.
 * @returns {Promise<Array>}
 */
export async function loadThinkers() {
  const response = await fetch('data/thinkers.json');
  if (!response.ok) {
    throw new Error(`thinkers.json yüklenemedi (${response.status})`);
  }
  return response.json();
}

/**
 * Etki ilişkilerini JSON dosyasından yükler.
 * @returns {Promise<Array>}
 */
export async function loadInfluences() {
  const response = await fetch('data/influences.json');
  if (!response.ok) {
    throw new Error(`influences.json yüklenemedi (${response.status})`);
  }
  return response.json();
}

/**
 * Tarihsel olayları JSON dosyasından yükler.
 * @returns {Promise<Array>}
 */
export async function loadEvents() {
  const response = await fetch('data/events.json');
  if (!response.ok) {
    throw new Error(`events.json yüklenemedi (${response.status})`);
  }
  return response.json();
}

/**
 * Verilen yılda hayatta olan düşünürleri şerit sırasına göre gruplayarak döndürür.
 * @param {number} year
 * @param {Array} thinkers
 * @param {Array} lanes
 */
export function getContemporaries(year, thinkers, lanes) {
  const alive = thinkers.filter((t) => t.birth <= year && (t.death ?? CURRENT_YEAR) >= year);
  const groups = [];

  for (const lane of lanes) {
    const items = alive
      .filter((t) => t.lane === lane.id)
      .sort((a, b) => a.birth - b.birth);
    if (items.length > 0) {
      groups.push({ lane, thinkers: items });
    }
  }

  return { total: alive.length, groups };
}

/**
 * Verilen yıla ±windowYears yakın tarihsel olayları kronolojik döndürür.
 * @param {number} year
 * @param {Array} events
 * @param {number} windowYears
 */
export function getNearbyEvents(year, events, windowYears = 10) {
  return events
    .filter((e) => Math.abs(e.year - year) <= windowYears)
    .slice()
    .sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year) || a.year - b.year);
}

/**
 * Etki grafiğini ve komşuluk haritalarını oluşturur.
 * @param {Array} thinkers
 * @param {Array} influences
 */
export function buildInfluenceGraph(thinkers, influences) {
  const thinkersById = new Map(thinkers.map((t) => [t.id, t]));
  const parentsMap = new Map();
  const childrenMap = new Map();
  const edges = [];

  for (const t of thinkers) {
    parentsMap.set(t.id, []);
    childrenMap.set(t.id, []);
  }

  for (let i = 0; i < influences.length; i++) {
    const inf = influences[i];
    const fromNode = thinkersById.get(inf.from);
    const toNode = thinkersById.get(inf.to);
    if (!fromNode || !toNode) continue;

    const edge = {
      ...inf,
      id: `${inf.from}->${inf.to}`,
      crossLane: fromNode.lane !== toNode.lane,
      fromName: fromNode.name,
      toName: toNode.name
    };
    edges.push(edge);
    childrenMap.get(inf.from).push(edge);
    parentsMap.get(inf.to).push(edge);
  }

  return { thinkersById, edges, parentsMap, childrenMap };
}

/**
 * Seçili düşünür için tüm geçişli etki zincirini (atalar + ardıllar) hesaplar.
 * @param {string} thinkerId
 * @param {object} graph
 */
export function computeInfluenceChain(thinkerId, graph) {
  if (!thinkerId || !graph.thinkersById.has(thinkerId)) {
    return null;
  }

  const directParents = graph.parentsMap.get(thinkerId) || [];
  const directChildren = graph.childrenMap.get(thinkerId) || [];

  const directNodeIds = new Set([thinkerId]);
  const directEdgeIds = new Set();

  for (const e of directParents) {
    directNodeIds.add(e.from);
    directEdgeIds.add(e.id);
  }
  for (const e of directChildren) {
    directNodeIds.add(e.to);
    directEdgeIds.add(e.id);
  }

  const ancestorNodes = new Set();
  const indirectEdgeIds = new Set();
  const upQueue = [thinkerId];
  const upVisited = new Set([thinkerId]);

  while (upQueue.length > 0) {
    const curr = upQueue.shift();
    for (const e of graph.parentsMap.get(curr) || []) {
      if (!directEdgeIds.has(e.id)) {
        indirectEdgeIds.add(e.id);
      }
      if (!upVisited.has(e.from)) {
        upVisited.add(e.from);
        ancestorNodes.add(e.from);
        upQueue.push(e.from);
      }
    }
  }

  const descendantNodes = new Set();
  const downQueue = [thinkerId];
  const downVisited = new Set([thinkerId]);

  while (downQueue.length > 0) {
    const curr = downQueue.shift();
    for (const e of graph.childrenMap.get(curr) || []) {
      if (!directEdgeIds.has(e.id)) {
        indirectEdgeIds.add(e.id);
      }
      if (!downVisited.has(e.to)) {
        downVisited.add(e.to);
        descendantNodes.add(e.to);
        downQueue.push(e.to);
      }
    }
  }

  const allNodeIds = new Set([thinkerId, ...ancestorNodes, ...descendantNodes]);
  const indirectNodeIds = new Set();
  for (const id of allNodeIds) {
    if (!directNodeIds.has(id)) {
      indirectNodeIds.add(id);
    }
  }

  return {
    rootId: thinkerId,
    directNodeIds,
    indirectNodeIds,
    allNodeIds,
    directEdgeIds,
    indirectEdgeIds,
    directParents,
    directChildren,
    ancestorCount: ancestorNodes.size,
    descendantCount: descendantNodes.size
  };
}

/**
 * Her şeritte düşünürleri doğum yılına göre sıralayıp çakışmayacak alt satırlara yerleştirir.
 * @param {Array} thinkers
 * @param {Array} lanes
 * @param {number} minYearGap
 * @returns {{ placed: Array, laneMeta: Map }}
 */
export function packLanes(thinkers, lanes, minYearGap = 55) {
  const laneMeta = new Map();
  const placed = [];

  for (const lane of lanes) {
    const laneThinkers = thinkers
      .filter((t) => t.lane === lane.id)
      .slice()
      .sort((a, b) => a.birth - b.birth || (a.death ?? CURRENT_YEAR) - (b.death ?? CURRENT_YEAR));

    const rowEndYears = [];
    const rowItems = [];

    for (const t of laneThinkers) {
      const startYear = t.birth;
      const endYear = t.death ?? CURRENT_YEAR;

      let assignedRow = -1;
      for (let r = 0; r < rowEndYears.length; r++) {
        if (startYear >= rowEndYears[r] + minYearGap) {
          assignedRow = r;
          rowEndYears[r] = endYear;
          break;
        }
      }

      if (assignedRow === -1) {
        assignedRow = rowEndYears.length;
        rowEndYears.push(endYear);
        rowItems.push([]);
      }

      const item = {
        ...t,
        endYear,
        row: assignedRow,
        prevEndInRow: null,
        nextStartInRow: null
      };
      rowItems[assignedRow].push(item);
      placed.push(item);
    }

    // Aynı satırdaki önceki ve sonraki düşünür sınırlarını kaydet (etiket taşma kontrolü için)
    for (const items of rowItems) {
      for (let i = 0; i < items.length; i++) {
        if (i > 0) items[i].prevEndInRow = items[i - 1].endYear;
        if (i < items.length - 1) items[i].nextStartInRow = items[i + 1].birth;
      }
    }

    laneMeta.set(lane.id, {
      ...lane,
      count: laneThinkers.length,
      rowCount: Math.max(2, rowEndYears.length)
    });
  }

  return { placed, laneMeta };
}
