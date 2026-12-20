/**
 * Düşünce Nehri — Sabitler, şeritler, okul renkleri ve biçimlendirme yardımcıları
 */

export const TIME_DOMAIN = [-720, 2036];
export const CURRENT_YEAR = 2026;

export const LANES = [
  { id: 'yunan-roma', label: 'Antik Yunan-Roma', shortLabel: 'Yunan-Roma' },
  { id: 'islam', label: 'İslam Dünyası', shortLabel: 'İslam' },
  { id: 'hindistan', label: 'Hindistan', shortLabel: 'Hindistan' },
  { id: 'cin', label: 'Çin', shortLabel: 'Çin' },
  { id: 'avrupa', label: 'Avrupa', shortLabel: 'Avrupa' },
  { id: 'anadolu-turkiye', label: 'Anadolu-Osmanlı-Türkiye', shortLabel: 'Anadolu-TR' }
];

export const SCHOOLS = {
  'doga-antik': { id: 'doga-antik', label: 'Doğa Felsefesi', shortLabel: 'Doğa Fels.', cssVar: '--school-doga-antik' },
  platoncu: { id: 'platoncu', label: 'Platoncu', shortLabel: 'Platoncu', cssVar: '--school-platoncu' },
  aristotelesci: { id: 'aristotelesci', label: 'Aristotelesçi', shortLabel: 'Aristotelesçi', cssVar: '--school-aristotelesci' },
  'stoa-epikur': { id: 'stoa-epikur', label: 'Stoa / Epikür', shortLabel: 'Stoa / Epikür', cssVar: '--school-stoa-epikur' },
  'kelam-islam': { id: 'kelam-islam', label: 'Kelam / İslam Felsefesi', shortLabel: 'Kelam / İslam', cssVar: '--school-kelam-islam' },
  tasavvuf: { id: 'tasavvuf', label: 'Tasavvuf', shortLabel: 'Tasavvuf', cssVar: '--school-tasavvuf' },
  'hint-budist': { id: 'hint-budist', label: 'Hint / Budist', shortLabel: 'Hint / Budist', cssVar: '--school-hint-budist' },
  'cin-dusunce': { id: 'cin-dusunce', label: 'Konfüçyüsçü / Taoist', shortLabel: 'Konfüçyüs / Tao', cssVar: '--school-cin-dusunce' },
  rasyonalist: { id: 'rasyonalist', label: 'Rasyonalist', shortLabel: 'Rasyonalist', cssVar: '--school-rasyonalist' },
  empirist: { id: 'empirist', label: 'Empirist', shortLabel: 'Empirist', cssVar: '--school-empirist' },
  varoluscu: { id: 'varoluscu', label: 'Varoluşçu / Çağdaş', shortLabel: 'Varoluşçu', cssVar: '--school-varoluscu' },
  evrimci: { id: 'evrimci', label: 'Evrimci Düşünce', shortLabel: 'Evrimci', cssVar: '--school-evrimci' }
};

export const ERAS = {
  all: { id: 'all', label: 'Tümü', domain: [-720, 2036] },
  antik: { id: 'antik', label: 'Antik Çağ', domain: [-720, 520] },
  ortacag: { id: 'ortacag', label: 'Ortaçağ', domain: [480, 1520] },
  modern: { id: 'modern', label: 'Modern', domain: [1480, 1870] },
  evrim: { id: 'evrim', label: 'Evrim & Çağdaş', domain: [1790, 2036] }
};

export const IDEAS = {
  'ruh-beden': {
    id: 'ruh-beden',
    label: 'Ruh-Beden Problemi',
    description: 'Zihin, ruh ve bilincin fiziksel bedenle ilişkisini sorgulayan düşünce hattı.'
  },
  'ozgur-irade': {
    id: 'ozgur-irade',
    label: 'Özgür İrade',
    description: 'İnsanın seçimleriyle nedensellik, kader ve belirlenimcilik arasındaki gerilim.'
  },
  'evrim-degisim': {
    id: 'evrim-degisim',
    label: 'Evrim / Değişim',
    description: 'Doğada, türlerde ve toplumlarda sürekli dönüşüm ve evrim düşüncesinin gelişimi.'
  },
  'bilginin-kaynagi': {
    id: 'bilginin-kaynagi',
    label: 'Bilginin Kaynağı',
    description: 'Hakikate akıl, duyusal deneyim, sezgi ya da dille nasıl ulaşıldığı sorusu.'
  },
  'tanrinin-varligi': {
    id: 'tanrinin-varligi',
    label: 'Tanrı\'nın Varlığı',
    description: 'Mutlak varlık, ilk neden, vahiy ile aklın uyumu ve seküler eleştiriler.'
  },
  'etik-iyi-yasam': {
    id: 'etik-iyi-yasam',
    label: 'Etik ve İyi Yaşam',
    description: 'Erdem, adalet, mutluluk ve insanın başkalarıyla doğru yaşama biçimi.'
  }
};

/**
 * Yılı Türkçe okunabilir biçime çevirir (MÖ 600, 1207).
 * @param {number} year
 * @returns {string}
 */
export function formatYear(year) {
  const rounded = Math.round(year);
  if (rounded < 0) return `MÖ ${Math.abs(rounded)}`;
  if (rounded === 0) return '1';
  return `${rounded}`;
}

/**
 * Düşünürün yaşam aralığını biçimlendirir.
 * @param {object} thinker
 * @returns {string}
 */
export function formatLifespan(thinker) {
  const prefix = thinker.circa ? '~' : '';
  const birthStr = `${prefix}${formatYear(thinker.birth)}`;
  if (thinker.death === null || thinker.death === undefined) {
    return `${birthStr} – günümüz`;
  }
  const deathStr = `${prefix}${formatYear(thinker.death)}`;
  return `${birthStr} – ${deathStr}`;
}

/**
 * Okul için CSS değişkeni başvurusunu döndürür.
 * @param {string} schoolId
 * @returns {string}
 */
export function getSchoolColor(schoolId) {
  const school = SCHOOLS[schoolId];
  return school ? `var(${school.cssVar})` : 'var(--accent)';
}

/**
 * HTML özel karakterlerini güvenli biçimde kaçırır.
 * @param {unknown} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const HONORIFIC_PREFIXES = [
  'İbn ',
  'El-',
  'Ebu ',
  'Ebû ',
  'Lao ',
  'Adi ',
  'Nâsır',
  'Hacı ',
  'Yunus ',
  'Mevlânâ'
];

/**
 * Dar çubuklar ve komşu boşluklar için düşünür adını kısaltır.
 * @param {string} name
 * @returns {string}
 */
export function getShortLabel(name) {
  const cleaned = String(name || '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned === 'Mevlânâ Celâleddîn-i Rûmî') return 'Mevlânâ';
  if (cleaned.length <= 13) return cleaned;

  const tokens = cleaned.split(/\s+/);
  if (tokens.length <= 1) return cleaned;

  if (HONORIFIC_PREFIXES.some((prefix) => cleaned.startsWith(prefix))) {
    return tokens.slice(0, 2).join(' ').replace(/-[ıi]$/u, '');
  }

  return tokens[tokens.length - 1];
}

/**
 * Görünür yıl aralığına en iyi uyan dönemi belirler (özel zoom ise null).
 * @param {[number, number]} domain
 * @returns {string|null}
 */
export function detectEraForDomain(domain) {
  if (!Array.isArray(domain) || domain.length !== 2) return null;
  const [d0, d1] = domain;
  const span = Math.max(1, d1 - d0);
  const totalSpan = TIME_DOMAIN[1] - TIME_DOMAIN[0];

  if (span >= totalSpan * 0.88) return 'all';

  let bestEra = null;
  let bestScore = -1;

  for (const era of Object.values(ERAS)) {
    if (era.id === 'all') continue;
    const [e0, e1] = era.domain;
    const eraSpan = Math.max(1, e1 - e0);
    const overlap = Math.max(0, Math.min(d1, e1) - Math.max(d0, e0));
    const overlapRatio = overlap / span;
    const eraCoverage = overlap / eraSpan;
    const spanRatio = span / eraSpan;

    if (overlapRatio >= 0.55 && eraCoverage >= 0.55 && spanRatio >= 0.45 && spanRatio <= 1.85) {
      const score = overlapRatio * 0.6 + eraCoverage * 0.4;
      if (score > bestScore) {
        bestScore = score;
        bestEra = era.id;
      }
    }
  }

  return bestEra;
}
