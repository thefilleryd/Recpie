const UNICODE_FRACTIONS = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅐': 1 / 7,
  '⅑': 1 / 9,
  '⅒': 0.1,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};

const UNIT_ALIASES = new Map([
  ['cup', 'cup'], ['cups', 'cup'], ['c', 'cup'], ['c.', 'cup'],
  ['tbsp', 'tbsp'], ['tbs', 'tbsp'], ['tbsp.', 'tbsp'], ['tablespoon', 'tbsp'], ['tablespoons', 'tbsp'], ['tbl', 'tbsp'],
  ['tsp', 'tsp'], ['tsp.', 'tsp'], ['teaspoon', 'tsp'], ['teaspoons', 'tsp'],
  ['fl oz', 'fl oz'], ['fl. oz', 'fl oz'], ['fl. oz.', 'fl oz'], ['fluid ounce', 'fl oz'], ['fluid ounces', 'fl oz'],
  ['oz', 'oz'], ['oz.', 'oz'], ['ounce', 'oz'], ['ounces', 'oz'],
  ['lb', 'lb'], ['lbs', 'lb'], ['lb.', 'lb'], ['lbs.', 'lb'], ['pound', 'lb'], ['pounds', 'lb'],
  ['g', 'g'], ['g.', 'g'], ['gram', 'g'], ['grams', 'g'],
  ['kg', 'kg'], ['kg.', 'kg'], ['kilogram', 'kg'], ['kilograms', 'kg'],
  ['ml', 'ml'], ['ml.', 'ml'], ['milliliter', 'ml'], ['milliliters', 'ml'], ['millilitre', 'ml'], ['millilitres', 'ml'],
  ['dl', 'dl'], ['dl.', 'dl'], ['deciliter', 'dl'], ['deciliters', 'dl'], ['decilitre', 'dl'], ['decilitres', 'dl'],
  ['l', 'l'], ['l.', 'l'], ['liter', 'l'], ['liters', 'l'], ['litre', 'l'], ['litres', 'l'],
  ['pt', 'pt'], ['pint', 'pt'], ['pints', 'pt'],
  ['qt', 'qt'], ['quart', 'qt'], ['quarts', 'qt'],
  ['pinch', 'pinch'], ['pinches', 'pinch'],
  ['clove', 'clove'], ['cloves', 'clove'],
  ['can', 'can'], ['cans', 'can'],
  ['sprig', 'sprig'], ['sprigs', 'sprig'],
  ['slice', 'slice'], ['slices', 'slice'],
  ['piece', 'piece'], ['pieces', 'piece'],
  ['bunch', 'bunch'], ['bunches', 'bunch'],
  ['package', 'package'], ['packages', 'package'], ['pkg', 'package'],
  ['stick', 'stick'], ['sticks', 'stick'],
]);

const CULINARY_CUP_GRAMS = [
  { pattern: /\b(all-purpose|bread|cake|pastry|plain|whole wheat)\s+flour\b|\bflour\b/i, gramsPerCup: 128 },
  { pattern: /\b(powdered|confectioners|icing)\s+sugar\b/i, gramsPerCup: 120 },
  { pattern: /\bbrown\s+sugar\b/i, gramsPerCup: 213 },
  { pattern: /\b(granulated|white|caster)\s+sugar\b|\bsugar\b/i, gramsPerCup: 200 },
  { pattern: /\bbutter\b/i, gramsPerCup: 227 },
  { pattern: /\brolled\s+oats\b|\boats\b/i, gramsPerCup: 90 },
  { pattern: /\bcocoa\s+powder\b/i, gramsPerCup: 85 },
  { pattern: /\b(rice|jasmine rice|basmati rice)\b/i, gramsPerCup: 185 },
  { pattern: /\b(grated|shredded|crumbled)?\s*(parmesan|cheddar|mozzarella|feta|cheese)\b/i, gramsPerCup: 115 },
];

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeUrl(url) {
  const raw = String(url ?? '').trim();
  if (!raw) return '';
  if (raw.startsWith('./') || raw.startsWith('../') || raw.startsWith('assets/')) {
    return raw;
  }
  if (/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
    return raw;
  }
  try {
    const parsed = new URL(raw, window.location.href);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return raw;
    }
  } catch {
    return '';
  }
  return '';
}

export function classifyImageUrl(url) {
  const raw = String(url ?? '').trim();
  if (!raw) return 'empty';
  let parsed;
  try {
    parsed = new URL(raw, window.location.href);
  } catch {
    return 'other';
  }
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();

  if (host === 'photos.app.goo.gl') {
    return 'google-share';
  }
  if (host === 'photos.google.com') {
    if (path.startsWith('/share/') || path.includes('/share/')) {
      return 'google-share';
    }
    return 'google-private';
  }
  if (host.endsWith('.googleusercontent.com') || host.endsWith('.ggpht.com')) {
    return 'google-direct';
  }
  return 'other';
}

export function upgradeGoogleImageSize(url, width = 1200) {
  const raw = String(url ?? '').trim();
  if (!raw) return '';
  if (!/^https?:\/\/[^/]*(?:googleusercontent\.com|ggpht\.com)\//i.test(raw)) {
    return raw;
  }
  // Google Photos og:image links often carry a cropped social suffix like =w600-h315-p-k
  return raw.replace(/=[whs]\d+[^/?#]*(?=[?#]|$)/i, `=w${width}`);
}

export function normalizeUrl(url) {
  const raw = String(url ?? '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const trackingParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'mc_cid', 'mc_eid'];
    trackingParams.forEach((p) => parsed.searchParams.delete(p));
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, '') || '';
    const search = parsed.searchParams.toString();
    return `${parsed.protocol}//${host}${path}${search ? `?${search}` : ''}`;
  } catch {
    return raw.toLowerCase().replace(/\/+$/, '');
  }
}

export function generateId(title = 'recipe') {
  const slug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'recipe';
  const rand = Math.random().toString(36).slice(2, 7);
  return `${slug}-${rand}`;
}

export function formatDuration(minutes) {
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) return '—';
  const rounded = Math.round(mins);
  if (rounded < 60) return `${rounded} min`;
  const hrs = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

export function formatTotalTime(prepTime, cookTime) {
  const total = (Number(prepTime) || 0) + (Number(cookTime) || 0);
  return total > 0 ? formatDuration(total) : '—';
}

export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUtf8(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function parseSingleNumber(token) {
  const trimmed = token.trim();
  if (!trimmed) return null;

  if (UNICODE_FRACTIONS[trimmed] !== undefined) {
    return UNICODE_FRACTIONS[trimmed];
  }

  // Mixed number with unicode fraction e.g. "1½" or "1 ½"
  const unicodeMixed = trimmed.match(/^(\d+)\s*([¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])$/);
  if (unicodeMixed) {
    return Number(unicodeMixed[1]) + UNICODE_FRACTIONS[unicodeMixed[2]];
  }

  // Mixed number e.g. "1 1/2"
  const mixed = trimmed.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const den = Number(mixed[3]);
    return den ? Number(mixed[1]) + Number(mixed[2]) / den : null;
  }

  // Simple fraction e.g. "3/4"
  const frac = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    return den ? Number(frac[1]) / den : null;
  }

  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function formatQuantity(num, preferMetric = false) {
  if (!Number.isFinite(num)) return '';
  if (preferMetric) {
    if (num >= 100) return String(Math.round(num));
    if (num >= 10) return String(Math.round(num * 2) / 2);
    return String(Math.round(num * 10) / 10);
  }

  // Try friendly fractions for culinary readability when small
  const whole = Math.floor(num + 1e-6);
  const rem = num - whole;
  const fractions = [
    [0, ''],
    [0.125, '⅛'],
    [0.25, '¼'],
    [1 / 3, '⅓'],
    [0.375, '⅜'],
    [0.5, '½'],
    [0.625, '⅝'],
    [2 / 3, '⅔'],
    [0.75, '¾'],
    [0.875, '⅞'],
  ];

  for (const [val, symbol] of fractions) {
    if (Math.abs(rem - val) < 0.025) {
      if (whole === 0 && symbol) return symbol;
      if (symbol) return `${whole} ${symbol}`;
      return String(whole);
    }
  }
  if (Math.abs(rem - 1) < 0.025) {
    return String(whole + 1);
  }

  const rounded = num >= 10 ? Math.round(num * 10) / 10 : Math.round(num * 100) / 100;
  return String(Number(rounded.toFixed(2)));
}

export function parseIngredientLine(line) {
  const raw = String(line ?? '').trim();
  if (!raw) {
    return { raw, qtyMin: null, qtyMax: null, unit: '', unitRaw: '', rest: '' };
  }

  // Replace unicode fractions surrounded cleanly so regex can detect them
  const qtyPattern =
    '^((?:\\d+\\s+\\d+\\/\\d+|\\d+\\s*[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]))(?:\\s*(?:-|–|to)\\s*((?:\\d+\\s+\\d+\\/\\d+|\\d+\\s*[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])))?\\s+(.*)$';
  const match = raw.match(new RegExp(qtyPattern, 'i'));
  if (!match) {
    return { raw, qtyMin: null, qtyMax: null, unit: '', unitRaw: '', rest: raw };
  }

  const qtyMin = parseSingleNumber(match[1]);
  const qtyMax = match[2] ? parseSingleNumber(match[2]) : null;
  const remainder = match[3].trim();

  // Check multi-word unit "fl oz" / "fluid ounce(s)" first
  const flOzMatch = remainder.match(/^(fl\.?\s*oz\.?|fluid\s+ounces?)\b\.?\s*(.*)$/i);
  if (flOzMatch) {
    return {
      raw,
      qtyMin,
      qtyMax,
      unit: 'fl oz',
      unitRaw: flOzMatch[1],
      rest: flOzMatch[2].trim(),
    };
  }

  const unitMatch = remainder.match(/^([a-zA-Z]+\.?)\s*(.*)$/);
  if (unitMatch) {
    const candidate = unitMatch[1].toLowerCase();
    const canonical = UNIT_ALIASES.get(candidate) || UNIT_ALIASES.get(candidate.replace(/\.$/, ''));
    if (canonical) {
      return {
        raw,
        qtyMin,
        qtyMax,
        unit: canonical,
        unitRaw: unitMatch[1],
        rest: unitMatch[2].trim(),
      };
    }
  }

  return { raw, qtyMin, qtyMax, unit: '', unitRaw: '', rest: remainder };
}

function formatUnitDisplay(canonicalUnit, qty, originalRawUnit) {
  if (!canonicalUnit) return '';
  const singularPlural = {
    cup: ['cup', 'cups'],
    clove: ['clove', 'cloves'],
    can: ['can', 'cans'],
    sprig: ['sprig', 'sprigs'],
    slice: ['slice', 'slices'],
    piece: ['piece', 'pieces'],
    bunch: ['bunch', 'bunches'],
    pinch: ['pinch', 'pinches'],
    package: ['package', 'packages'],
    stick: ['stick', 'sticks'],
    ounce: ['ounce', 'ounces'],
    pound: ['pound', 'pounds'],
  };
  if (singularPlural[canonicalUnit]) {
    const [sing, plur] = singularPlural[canonicalUnit];
    return qty > 1 ? plur : sing;
  }
  return originalRawUnit || canonicalUnit;
}

function convertToMetric(qty, unit, restText) {
  const gramsMatch = CULINARY_CUP_GRAMS.find((entry) => entry.pattern.test(restText));

  switch (unit) {
    case 'oz':
      return { qty: qty * 28.35, unit: 'g' };
    case 'lb':
      return { qty: qty * 453.6, unit: 'g' };
    case 'kg':
      return { qty: qty * 1000, unit: 'g' };
    case 'g':
      return { qty, unit: 'g' };
    case 'stick':
      return { qty: qty * 113, unit: 'g' };
    case 'tsp':
      return { qty: qty * 5, unit: 'ml' };
    case 'tbsp':
      return { qty: qty * 15, unit: 'ml' };
    case 'fl oz':
      return { qty: qty * 30, unit: 'ml' };
    case 'cup': {
      if (gramsMatch) {
        return { qty: qty * gramsMatch.gramsPerCup, unit: 'g' };
      }
      const ml = qty * 240;
      return ml >= 100 ? { qty: ml / 100, unit: 'dl' } : { qty: ml, unit: 'ml' };
    }
    case 'pt': {
      const dl = (qty * 473) / 100;
      return { qty: dl, unit: 'dl' };
    }
    case 'qt': {
      const dl = (qty * 946) / 100;
      return { qty: dl, unit: 'dl' };
    }
    case 'l':
      return { qty: qty * 10, unit: 'dl' };
    case 'dl':
      return { qty, unit: 'dl' };
    case 'ml':
      return qty >= 150 && qty % 50 === 0 ? { qty: qty / 100, unit: 'dl' } : { qty, unit: 'ml' };
    default:
      return null;
  }
}

function scaleParentheticalAmounts(text, scaleFactor) {
  return text.replace(/\((\d+(?:\.\d+)?)\s*(g|kg|ml|dl|l|oz|lb)\)/gi, (_, numStr, unitStr) => {
    const val = Number(numStr) * scaleFactor;
    return `(${formatQuantity(val, true)} ${unitStr.toLowerCase()})`;
  });
}

export function formatIngredientLine(line, scaleFactor = 1, unitMode = 'original') {
  const parsed = parseIngredientLine(line);
  if (parsed.qtyMin === null) {
    return {
      text: parsed.raw,
      quantityText: '',
      nameText: parsed.raw,
    };
  }

  const scaledMin = parsed.qtyMin * scaleFactor;
  const scaledMax = parsed.qtyMax !== null ? parsed.qtyMax * scaleFactor : null;
  const restScaled = scaleParentheticalAmounts(parsed.rest, scaleFactor);

  if (unitMode === 'metric') {
    // If ingredient already includes an inline metric parenthetical like "(113 g)", prefer it directly in metric mode
    const inlineMetric = parsed.rest.match(/\((\d+(?:\.\d+)?)\s*(g|ml|dl)\)/i);
    if (inlineMetric && ['cup', 'oz', 'lb', 'stick'].includes(parsed.unit)) {
      const mVal = Number(inlineMetric[1]) * scaleFactor;
      const mUnit = inlineMetric[2].toLowerCase();
      const cleanedRest = parsed.rest.replace(inlineMetric[0], '').replace(/\s{2,}/g, ' ').trim();
      const qStr = `${formatQuantity(mVal, true)} ${mUnit}`;
      return {
        text: `${qStr} ${cleanedRest}`.trim(),
        quantityText: qStr,
        nameText: cleanedRest,
      };
    }

    const convMin = convertToMetric(scaledMin, parsed.unit, parsed.rest);
    if (convMin) {
      const convMax = scaledMax !== null ? convertToMetric(scaledMax, parsed.unit, parsed.rest) : null;
      const qtyStr = convMax
        ? `${formatQuantity(convMin.qty, true)}–${formatQuantity(convMax.qty, true)} ${convMin.unit}`
        : `${formatQuantity(convMin.qty, true)} ${convMin.unit}`;
      return {
        text: `${qtyStr} ${restScaled}`.trim(),
        quantityText: qtyStr,
        nameText: restScaled,
      };
    }
  }

  const maxStr = scaledMax !== null ? `–${formatQuantity(scaledMax)}` : '';
  const unitDisplay = formatUnitDisplay(parsed.unit, scaledMax ?? scaledMin, parsed.unitRaw);
  const quantityText = `${formatQuantity(scaledMin)}${maxStr}${unitDisplay ? ` ${unitDisplay}` : ''}`.trim();

  return {
    text: `${quantityText} ${restScaled}`.trim(),
    quantityText,
    nameText: restScaled,
  };
}

export function extractIngredientKeywords(line) {
  const parsed = parseIngredientLine(line);
  const text = (parsed.rest || parsed.raw)
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[,.;:!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}
