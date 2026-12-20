#!/usr/bin/env node
/**
 * Düşünce Nehri — Wikidata Doğrulama Script'i (Salt Okunur)
 *
 * data/thinkers.json ve data/influences.json kayıtlarını Wikidata API ile karşılaştırır:
 * - P569: Doğum tarihi
 * - P570: Ölüm tarihi
 * - P737: Etkilendiği kişiler (influenced by)
 *
 * Uyuşmazlıkları terminale ve reports/wikidata-report.md dosyasına raporlar;
 * veri dosyalarında otomatik değişiklik YAPMAZ.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const THINKERS_PATH = path.join(ROOT_DIR, 'data', 'thinkers.json');
const INFLUENCES_PATH = path.join(ROOT_DIR, 'data', 'influences.json');
const REPORT_PATH = path.join(ROOT_DIR, 'reports', 'wikidata-report.md');

const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const USER_AGENT = 'DusunceNehri/1.0 (https://github.com/dusunce-nehri; verification-script)';
const CIRCA_TOLERANCE_YEARS = 10;

function parseWikidataYear(timeStr) {
  if (typeof timeStr !== 'string') return null;
  const match = /^([+-])(\d+)-/.exec(timeStr);
  if (!match) return null;
  const sign = match[1] === '-' ? -1 : 1;
  const yearNum = Number(match[2]);
  if (Number.isNaN(yearNum)) return null;
  return sign * yearNum;
}

function extractClaimYears(claims, prop) {
  const list = claims?.[prop];
  if (!Array.isArray(list) || list.length === 0) return [];

  const rankOrder = { preferred: 0, normal: 1, deprecated: 2 };
  const valid = list
    .filter((c) => c.rank !== 'deprecated')
    .sort((a, b) => (rankOrder[a.rank] ?? 1) - (rankOrder[b.rank] ?? 1));

  const years = [];
  for (const claim of valid) {
    const timeVal = claim?.mainsnak?.datavalue?.value?.time;
    const yr = parseWikidataYear(timeVal);
    if (yr !== null && !years.includes(yr)) {
      years.push(yr);
    }
  }
  return years;
}

function extractInfluencedByQids(claims) {
  const list = claims?.P737;
  if (!Array.isArray(list)) return new Set();

  const qids = new Set();
  for (const claim of list) {
    if (claim.rank === 'deprecated') continue;
    const id = claim?.mainsnak?.datavalue?.value?.id;
    if (id) qids.add(id);
  }
  return qids;
}

function formatYearTr(year) {
  if (year === null || year === undefined) return 'günümüz / yok';
  if (year < 0) return `MÖ ${Math.abs(year)}`;
  return `${year}`;
}

async function fetchWikidataEntities(qids) {
  const entities = new Map();
  const batchSize = 50;

  for (let i = 0; i < qids.length; i += batchSize) {
    const batch = qids.slice(i, i + batchSize);
    const url = new URL(WIKIDATA_API);
    url.searchParams.set('action', 'wbgetentities');
    url.searchParams.set('ids', batch.join('|'));
    url.searchParams.set('props', 'labels|claims');
    url.searchParams.set('languages', 'tr|en');
    url.searchParams.set('format', 'json');

    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      }
    });

    if (!res.ok) {
      throw new Error(`Wikidata API hatası: HTTP ${res.status}`);
    }

    const json = await res.json();
    if (json.entities) {
      for (const [qid, data] of Object.entries(json.entities)) {
        entities.set(qid, data);
      }
    }
  }

  return entities;
}

function compareYear(localYear, wdYears, isCirca, isLivingField = false) {
  if (localYear === null && isLivingField) {
    if (wdYears.length === 0) {
      return { status: 'match', detail: 'Yaşayan düşünür (Wikidata P570 boş)' };
    }
    return {
      status: 'mismatch',
      detail: `Yerel yaşayan (null), Wikidata P570: ${wdYears.map(formatYearTr).join(' / ')}`
    };
  }

  if (wdYears.length === 0) {
    return { status: 'missing_wd', detail: 'Wikidata üzerinde tarih kaydı yok' };
  }

  if (wdYears.includes(localYear)) {
    return { status: 'match', detail: 'Tam eşleşme' };
  }

  let closest = wdYears[0];
  let minDiff = Math.abs(localYear - closest);
  for (const y of wdYears) {
    const diff = Math.abs(localYear - y);
    if (diff < minDiff) {
      minDiff = diff;
      closest = y;
    }
  }

  if (isCirca && minDiff <= CIRCA_TOLERANCE_YEARS) {
    return {
      status: 'circa_note',
      detail: `Yaklaşık tarih farkı (${minDiff} yıl): yerel ${formatYearTr(localYear)}, Wikidata ${formatYearTr(closest)}`
    };
  }

  return {
    status: 'mismatch',
    detail: `Fark ${minDiff} yıl: yerel ${formatYearTr(localYear)}, Wikidata ${wdYears.map(formatYearTr).join(' / ')}`
  };
}

async function main() {
  const [thinkersRaw, influencesRaw] = await Promise.all([
    fs.readFile(THINKERS_PATH, 'utf8'),
    fs.readFile(INFLUENCES_PATH, 'utf8')
  ]);

  const thinkers = JSON.parse(thinkersRaw);
  const influences = JSON.parse(influencesRaw);

  const qids = [...new Set(thinkers.map((t) => t.wikidataId).filter(Boolean))];
  console.log(`Wikidata'dan ${qids.length} düşünür sorgulanıyor...`);

  const entities = await fetchWikidataEntities(qids);

  const dateMismatches = [];
  const circaNotes = [];
  const missingWdDates = [];
  const missingEntities = [];
  const labelChecks = [];

  const qidToThinker = new Map();
  for (const t of thinkers) {
    if (t.wikidataId) qidToThinker.set(t.wikidataId, t);
  }

  const wdParentsByThinker = new Map();

  for (const t of thinkers) {
    const entity = t.wikidataId ? entities.get(t.wikidataId) : null;
    if (!entity || entity.missing !== undefined) {
      missingEntities.push(t);
      continue;
    }

    const wdLabel = entity.labels?.tr?.value || entity.labels?.en?.value || '(etiket yok)';
    labelChecks.push({ id: t.id, name: t.name, qid: t.wikidataId, wdLabel });

    const birthYears = extractClaimYears(entity.claims, 'P569');
    const deathYears = extractClaimYears(entity.claims, 'P570');
    wdParentsByThinker.set(t.id, extractInfluencedByQids(entity.claims));

    const birthCmp = compareYear(t.birth, birthYears, t.circa, false);
    const deathCmp = compareYear(t.death, deathYears, t.circa, true);

    for (const [field, cmp] of [
      ['Doğum (P569)', birthCmp],
      ['Ölüm (P570)', deathCmp]
    ]) {
      if (cmp.status === 'mismatch') {
        dateMismatches.push({ thinker: t, wdLabel, field, detail: cmp.detail });
      } else if (cmp.status === 'circa_note') {
        circaNotes.push({ thinker: t, wdLabel, field, detail: cmp.detail });
      } else if (cmp.status === 'missing_wd') {
        missingWdDates.push({ thinker: t, wdLabel, field });
      }
    }
  }

  // Etki ilişkileri (P737) karşılaştırması
  const thinkersById = new Map(thinkers.map((t) => [t.id, t]));
  const localEdgeSet = new Set(influences.map((e) => `${e.from}->${e.to}`));

  const verifiedInfluences = [];
  const localOnlyInfluences = [];
  const wdOnlySuggestions = [];

  for (const inf of influences) {
    const fromT = thinkersById.get(inf.from);
    const toT = thinkersById.get(inf.to);
    if (!fromT || !toT) continue;

    const toWdParents = wdParentsByThinker.get(toT.id);
    if (toWdParents && fromT.wikidataId && toWdParents.has(fromT.wikidataId)) {
      verifiedInfluences.push({ from: fromT, to: toT });
    } else {
      localOnlyInfluences.push({ from: fromT, to: toT });
    }
  }

  for (const toT of thinkers) {
    const wdParents = wdParentsByThinker.get(toT.id);
    if (!wdParents) continue;
    for (const parentQid of wdParents) {
      const fromT = qidToThinker.get(parentQid);
      if (fromT && fromT.id !== toT.id && !localEdgeSet.has(`${fromT.id}->${toT.id}`)) {
        wdOnlySuggestions.push({ from: fromT, to: toT });
      }
    }
  }

  // Terminal özeti
  console.log('\n=== WIKIDATA DOĞRULAMA ÖZETİ ===');
  console.log(`Toplam düşünür: ${thinkers.length} (Bulunan QID: ${labelChecks.length}, Eksik QID: ${missingEntities.length})`);
  console.log(`Tarih uyuşmazlıkları: ${dateMismatches.length}`);
  console.log(`Yaklaşık tarih notları (±${CIRCA_TOLERANCE_YEARS} yıl): ${circaNotes.length}`);
  console.log(`Wikidata'da tarihi eksik alanlar: ${missingWdDates.length}`);
  console.log(`Etki ilişkileri (P737) — Doğrulanan: ${verifiedInfluences.length} / ${influences.length}`);
  console.log(`Wikidata P737'de olup yerelde olmayan ek öneriler: ${wdOnlySuggestions.length}`);

  if (dateMismatches.length > 0) {
    console.log('\n--- Tarih Uyuşmazlıkları ---');
    for (const m of dateMismatches.slice(0, 20)) {
      console.log(`- ${m.thinker.name} (${m.thinker.wikidataId} / ${m.wdLabel}) [${m.field}]: ${m.detail}`);
    }
    if (dateMismatches.length > 20) {
      console.log(`... ve ${dateMismatches.length - 20} tane daha (ayrıntılar reports/wikidata-report.md içinde).`);
    }
  }

  // Markdown raporu üret
  const nowStr = new Date().toISOString();
  const lines = [
    '# Wikidata Doğrulama Raporu',
    '',
    `Oluşturulma zamanı: \`${nowStr}\``,
    '',
    '## Özet',
    `- **Toplam düşünür:** ${thinkers.length} (Eşleşen QID: ${labelChecks.length}, Eksik QID: ${missingEntities.length})`,
    `- **Tarih uyuşmazlıkları:** ${dateMismatches.length}`,
    `- **Yaklaşık tarih notları (±${CIRCA_TOLERANCE_YEARS} yıl, circa):** ${circaNotes.length}`,
    `- **Wikidata'da eksik tarih alanı:** ${missingWdDates.length}`,
    `- **Etki ilişkileri (P737):** ${verifiedInfluences.length} doğrulandı / ${localOnlyInfluences.length} yalnızca yerel veri`,
    `- **Wikidata P737 ek önerileri:** ${wdOnlySuggestions.length}`,
    ''
  ];

  lines.push('## 1. Tarih Uyuşmazlıkları');
  if (dateMismatches.length === 0) {
    lines.push('Uyuşmazlık bulunamadı.');
  } else {
    lines.push('| Düşünür | QID (Wikidata Etiketi) | Alan | Detay |');
    lines.push('| --- | --- | --- | --- |');
    for (const m of dateMismatches) {
      lines.push(`| ${m.thinker.name} | \`${m.thinker.wikidataId}\` (${m.wdLabel}) | ${m.field} | ${m.detail} |`);
    }
  }
  lines.push('');

  lines.push(`## 2. Yaklaşık Tarih Notları (±${CIRCA_TOLERANCE_YEARS} yıl)`);
  if (circaNotes.length === 0) {
    lines.push('Not yok.');
  } else {
    lines.push('| Düşünür | QID | Alan | Detay |');
    lines.push('| --- | --- | --- | --- |');
    for (const c of circaNotes) {
      lines.push(`| ${c.thinker.name} | \`${c.thinker.wikidataId}\` | ${c.field} | ${c.detail} |`);
    }
  }
  lines.push('');

  lines.push('## 3. Wikidata P737 ile Doğrulanan Etki İlişkileri');
  lines.push(`Toplam ${verifiedInfluences.length} ilişki Wikidata \`P737\` (influenced by) ile doğrudan doğrulandı:`);
  for (const v of verifiedInfluences) {
    lines.push(`- ${v.from.name} → ${v.to.name}`);
  }
  lines.push('');

  lines.push('## 4. Wikidata P737 Üzerinde Bulunan Ek Bağ Önerileri');
  if (wdOnlySuggestions.length === 0) {
    lines.push('Ek öneri yok.');
  } else {
    for (const s of wdOnlySuggestions) {
      lines.push(`- ${s.from.name} (\`${s.from.wikidataId}\`) → ${s.to.name} (\`${s.to.wikidataId}\`)`);
    }
  }
  lines.push('');

  await fs.mkdir(path.dirname(REPORT_PATH), { recursive: true });
  await fs.writeFile(REPORT_PATH, lines.join('\n'), 'utf8');
  console.log(`\nRapor yazıldı: ${REPORT_PATH}`);
}

main().catch((err) => {
  console.error('Doğrulama başarısız:', err);
  process.exitCode = 1;
});
