import { sanitizeUrl, upgradeGoogleImageSize } from './utils.js';

export function parseIsoDurationToMinutes(iso) {
  if (typeof iso === 'number' && Number.isFinite(iso)) return Math.round(iso);
  const str = String(iso ?? '').trim();
  if (!str) return 0;

  // Numeric string like "25" or "25 min"
  if (/^\d+$/.test(str)) return Number(str);

  const isoMatch = str.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (isoMatch) {
    const days = Number(isoMatch[1] || 0);
    const hours = Number(isoMatch[2] || 0);
    const mins = Number(isoMatch[3] || 0);
    const secs = Number(isoMatch[4] || 0);
    return days * 24 * 60 + hours * 60 + mins + Math.round(secs / 60);
  }

  let total = 0;
  const hrMatch = str.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hour|hours|tim|timme|timmar)\b/i);
  const minMatch = str.match(/(\d+(?:[.,]\d+)?)\s*(?:m|min|mins|minute|minutes|minut|minuter)\b/i);
  if (hrMatch) total += Math.round(Number(hrMatch[1].replace(',', '.')) * 60);
  if (minMatch) total += Math.round(Number(minMatch[1].replace(',', '.')));
  return total;
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  const textarea = document.createElement('textarea');
  textarea.innerHTML = String(str);
  return textarea.value;
}

function cleanText(str) {
  return decodeHtmlEntities(String(str ?? ''))
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseServingsCount(yieldVal) {
  if (typeof yieldVal === 'number' && Number.isFinite(yieldVal) && yieldVal > 0) {
    return Math.round(yieldVal);
  }
  const raw = Array.isArray(yieldVal) ? yieldVal[0] : yieldVal;
  const match = String(raw ?? '').match(/(\d+)/);
  return match ? Math.max(1, Number(match[1])) : 4;
}

function extractImageUrl(imageField, baseUrl = '') {
  const pick = (item) => {
    if (!item) return '';
    if (typeof item === 'string') return item;
    if (typeof item === 'object') return item.url || item.contentUrl || '';
    return '';
  };
  let candidate = '';
  if (Array.isArray(imageField)) {
    for (const item of imageField) {
      candidate = pick(item);
      if (candidate) break;
    }
  } else {
    candidate = pick(imageField);
  }
  if (!candidate) return '';
  try {
    const resolved = baseUrl ? new URL(candidate, baseUrl).href : candidate;
    return sanitizeUrl(resolved);
  } catch {
    return sanitizeUrl(candidate);
  }
}

function extractInstructionsFromJsonLd(field) {
  const steps = [];
  const walk = (node) => {
    if (!node) return;
    if (typeof node === 'string') {
      node
        .split(/\r?\n+/)
        .map((s) => cleanText(s))
        .filter(Boolean)
        .forEach((s) => steps.push(s.replace(/^(?:step\s*\d+[:.)]?|\d+[:.)])\s*/i, '')));
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node === 'object') {
      if (Array.isArray(node.itemListElement)) {
        walk(node.itemListElement);
        return;
      }
      if (node.text || node.name) {
        const text = cleanText(node.text || node.name);
        if (text) steps.push(text.replace(/^(?:step\s*\d+[:.)]?|\d+[:.)])\s*/i, ''));
      }
    }
  };
  walk(field);
  return steps.filter(Boolean);
}

function extractTagsFromJsonLd(recipeObj) {
  const tags = new Set();
  const addTokens = (val) => {
    if (!val) return;
    const arr = Array.isArray(val) ? val : String(val).split(/[,;|]/);
    arr.forEach((item) => {
      const cleaned = cleanText(item);
      if (cleaned && cleaned.length <= 28) tags.add(cleaned);
    });
  };
  addTokens(recipeObj.recipeCategory);
  addTokens(recipeObj.recipeCuisine);
  addTokens(recipeObj.keywords);
  if (Array.isArray(recipeObj.suitableForDiet)) {
    recipeObj.suitableForDiet.forEach((d) => {
      const name = String(d).split('/').pop().replace(/Diet$/i, '');
      if (name) tags.add(name);
    });
  }
  return Array.from(tags).slice(0, 6);
}

function findRecipeNode(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findRecipeNode(item);
      if (found) return found;
    }
    return null;
  }

  const type = obj['@type'];
  const types = Array.isArray(type) ? type : [type];
  if (types.some((t) => typeof t === 'string' && /(^|:|\/)Recipe$/i.test(t.trim()))) {
    return obj;
  }

  if (Array.isArray(obj['@graph'])) {
    const found = findRecipeNode(obj['@graph']);
    if (found) return found;
  }

  for (const key of Object.keys(obj)) {
    if (key === '@context') continue;
    const val = obj[key];
    if (val && typeof val === 'object') {
      const found = findRecipeNode(val);
      if (found) return found;
    }
  }
  return null;
}

export function parseRecipeFromHtml(htmlText, sourceUrl = '') {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, 'text/html');

  // 1. Prioritize JSON-LD (@type: "Recipe")
  const ldScripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
  for (const script of ldScripts) {
    const rawJson = script.textContent?.trim();
    if (!rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson);
      const recipeNode = findRecipeNode(parsed);
      if (recipeNode) {
        const ingredients = Array.isArray(recipeNode.recipeIngredient)
          ? recipeNode.recipeIngredient.map((item) => cleanText(item)).filter(Boolean)
          : [];
        const instructions = extractInstructionsFromJsonLd(recipeNode.recipeInstructions);
        const prepTime = parseIsoDurationToMinutes(recipeNode.prepTime);
        let cookTime = parseIsoDurationToMinutes(recipeNode.cookTime);
        if (!cookTime && !prepTime && recipeNode.totalTime) {
          cookTime = parseIsoDurationToMinutes(recipeNode.totalTime);
        }

        return {
          parserUsed: 'JSON-LD',
          title: cleanText(recipeNode.name) || cleanText(doc.title) || 'Imported Recipe',
          summary: cleanText(recipeNode.description).slice(0, 260),
          image: extractImageUrl(recipeNode.image, sourceUrl) ||
            extractImageUrl(doc.querySelector('meta[property="og:image"]')?.getAttribute('content'), sourceUrl),
          prepTime,
          cookTime,
          servings: parseServingsCount(recipeNode.recipeYield),
          tags: extractTagsFromJsonLd(recipeNode),
          ingredients,
          instructions,
          sourceUrl: sanitizeUrl(sourceUrl),
          notes: '',
        };
      }
    } catch {
      // Malformed JSON-LD block; continue checking others or fall back to HTML
    }
  }

  // 2. Microdata / Semantic HTML Fallback
  const title =
    cleanText(doc.querySelector('[itemprop="name"]')?.textContent) ||
    cleanText(doc.querySelector('meta[property="og:title"]')?.getAttribute('content')) ||
    cleanText(doc.querySelector('h1')?.textContent) ||
    cleanText(doc.title) ||
    'Imported Recipe';

  const summary =
    cleanText(doc.querySelector('[itemprop="description"]')?.textContent) ||
    cleanText(doc.querySelector('meta[property="og:description"]')?.getAttribute('content')) ||
    cleanText(doc.querySelector('meta[name="description"]')?.getAttribute('content')) ||
    '';

  const image =
    extractImageUrl(doc.querySelector('[itemprop="image"]')?.getAttribute('src'), sourceUrl) ||
    extractImageUrl(doc.querySelector('meta[property="og:image"]')?.getAttribute('content'), sourceUrl);

  let ingredients = Array.from(doc.querySelectorAll('[itemprop="recipeIngredient"], [itemprop="ingredients"], .wprm-recipe-ingredient, .tasty-recipes-ingredients li, .recipe-ingredients li'))
    .map((el) => cleanText(el.textContent))
    .filter(Boolean);

  let instructions = Array.from(doc.querySelectorAll('[itemprop="recipeInstructions"] li, [itemprop="recipeInstructions"] p, .wprm-recipe-instruction-text, .tasty-recipes-instructions li, .recipe-instructions li'))
    .map((el) => cleanText(el.textContent).replace(/^(?:step\s*\d+[:.)]?|\d+[:.)])\s*/i, ''))
    .filter(Boolean);

  // Heading-based fallback inside HTML
  if (ingredients.length === 0 || instructions.length === 0) {
    const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4'));
    for (const heading of headings) {
      const text = cleanText(heading.textContent).toLowerCase();
      let sibling = heading.nextElementSibling;
      while (sibling && !/^H[1-4]$/.test(sibling.tagName)) {
        if (ingredients.length === 0 && /\bingredient/i.test(text)) {
          const items = Array.from(sibling.querySelectorAll('li'));
          if (items.length) {
            ingredients = items.map((li) => cleanText(li.textContent)).filter(Boolean);
            break;
          }
        }
        if (instructions.length === 0 && /\b(instruction|direction|method|preparation|steps)\b/i.test(text)) {
          const items = Array.from(sibling.querySelectorAll('li, p'));
          if (items.length) {
            instructions = items
              .map((el) => cleanText(el.textContent).replace(/^(?:step\s*\d+[:.)]?|\d+[:.)])\s*/i, ''))
              .filter(Boolean);
            break;
          }
        }
        sibling = sibling.nextElementSibling;
      }
    }
  }

  // If HTML has minimal structure, treat body text with plain text parser
  if (ingredients.length === 0 && instructions.length === 0) {
    const bodyText = doc.body?.innerText || doc.body?.textContent || '';
    if (bodyText.trim()) {
      const textParsed = parseRecipeFromPlainText(bodyText);
      return {
        ...textParsed,
        parserUsed: 'HTML Text Fallback',
        title: title !== 'Imported Recipe' ? title : textParsed.title,
        summary: summary || textParsed.summary,
        image: image || textParsed.image,
        sourceUrl: sanitizeUrl(sourceUrl),
      };
    }
  }

  return {
    parserUsed: 'HTML Microdata/DOM',
    title,
    summary: summary.slice(0, 260),
    image,
    prepTime: parseIsoDurationToMinutes(doc.querySelector('[itemprop="prepTime"]')?.getAttribute('datetime') || ''),
    cookTime: parseIsoDurationToMinutes(doc.querySelector('[itemprop="cookTime"]')?.getAttribute('datetime') || ''),
    servings: parseServingsCount(doc.querySelector('[itemprop="recipeYield"]')?.textContent || ''),
    tags: [],
    ingredients,
    instructions,
    sourceUrl: sanitizeUrl(sourceUrl),
    notes: '',
  };
}

function looksLikeIngredientLine(line) {
  const cleaned = line.replace(/^[-*•☐✓✔]\s*/, '').trim();
  if (!cleaned || cleaned.length > 130) return false;
  if (/^(?:\d+(?:\.\d+)?|\d+\s*\/\s*\d+|[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/.test(cleaned)) {
    return true;
  }
  if (/^(?:a\s+pinch\s+of|pinch\s+of|salt\s+and\s+pepper|to\s+taste)/i.test(cleaned)) {
    return true;
  }
  return false;
}

export function parseRecipeFromPlainText(rawText) {
  const lines = String(rawText ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let title = '';
  let summary = '';
  let prepTime = 0;
  let cookTime = 0;
  let servings = 4;
  let tags = [];
  const ingredients = [];
  const instructions = [];

  let section = 'header';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Check explicit metadata prefixes
    const titleMeta = line.match(/^(?:title|recipe)\s*:\s*(.+)$/i);
    if (titleMeta && !title) {
      title = titleMeta[1].trim();
      continue;
    }
    const prepMeta = line.match(/^prep(?:\s*time)?\s*:\s*(.+)$/i);
    if (prepMeta) {
      prepTime = parseIsoDurationToMinutes(prepMeta[1]) || prepTime;
      continue;
    }
    const cookMeta = line.match(/^cook(?:\s*time)?\s*:\s*(.+)$/i);
    if (cookMeta) {
      cookTime = parseIsoDurationToMinutes(cookMeta[1]) || cookTime;
      continue;
    }
    const totalMeta = line.match(/^total(?:\s*time)?\s*:\s*(.+)$/i);
    if (totalMeta && !cookTime && !prepTime) {
      cookTime = parseIsoDurationToMinutes(totalMeta[1]);
      continue;
    }
    const servMeta = line.match(/^(?:servings|serves|yield)\s*:\s*(.+)$/i);
    if (servMeta) {
      servings = parseServingsCount(servMeta[1]);
      continue;
    }
    const tagsMeta = line.match(/^(?:tags|category|categories)\s*:\s*(.+)$/i);
    if (tagsMeta) {
      tags = tagsMeta[1].split(/[,;|]/).map((t) => t.trim()).filter(Boolean).slice(0, 6);
      continue;
    }

    // Check section headers
    if (/^(?:ingredients?|what you(?:'ll)? need|shopping list)\s*:?$/i.test(line)) {
      section = 'ingredients';
      continue;
    }
    if (/^(?:instructions?|directions?|method|preparation|steps?|how to make it)\s*:?$/i.test(line)) {
      section = 'instructions';
      continue;
    }
    if (/^(?:notes?|tips?)\s*:?$/i.test(line)) {
      section = 'notes';
      continue;
    }

    if (section === 'header') {
      if (!title) {
        title = line.replace(/^#+\s*/, '').trim();
        continue;
      }
      if (/^\d+[.)]\s+/.test(line) || /^step\s+\d+/i.test(line)) {
        section = 'instructions';
      } else if (looksLikeIngredientLine(line) || /^[-*•☐]\s+/.test(line)) {
        section = 'ingredients';
      } else if (!summary && line.length > 20 && line.length < 240) {
        summary = line;
        continue;
      } else {
        section = 'ingredients';
      }
    }

    if (section === 'ingredients') {
      // Detect transition from ingredients into numbered instructions if no explicit header was given
      if (/^(?:step\s*\d+[:.)]?|\d+[.)])\s+/i.test(line) && line.length > 25) {
        section = 'instructions';
      } else if (/^[A-Z].{45,}[.!?]$/.test(line) && !looksLikeIngredientLine(line)) {
        section = 'instructions';
      } else {
        const cleanedIng = line.replace(/^[-*•☐✓✔]\s*/, '').trim();
        // Skip sub-headings like "For the sauce:" unless informative, or keep cleanly?
        if (cleanedIng && !/^for\s+the\s+.+:$/i.test(cleanedIng)) {
          ingredients.push(cleanedIng);
        }
        continue;
      }
    }

    if (section === 'instructions') {
      const cleanedStep = line
        .replace(/^(?:step\s*\d+[:.)]?|\d+[.)]|[-*•])\s*/i, '')
        .trim();
      if (cleanedStep) instructions.push(cleanedStep);
    }
  }

  return {
    parserUsed: 'Plain Text Parser',
    title: title || 'Imported Recipe',
    summary,
    image: '',
    prepTime,
    cookTime,
    servings,
    tags,
    ingredients,
    instructions,
    sourceUrl: '',
    notes: '',
  };
}

function buildCorsProxyUrl(proxyTemplate, targetUrl) {
  const encoded = encodeURIComponent(targetUrl);
  const template = String(proxyTemplate || '').trim();
  if (!template) return '';
  if (template.includes('{url}')) {
    return template.replace('{url}', encoded);
  }
  if (template.endsWith('=') || template.endsWith('?')) {
    return `${template}${encoded}`;
  }
  return `${template}${template.includes('?') ? '&' : '?'}url=${encoded}`;
}

async function fetchWithTimeout(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function stripInlineMarkdown(str) {
  return String(str ?? '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(?<!\w)\*([^\s*][^*]*?)\*(?!\w)/g, '$1')
    .replace(/(?<!\w)_([^\s_][^_]*?)_(?!\w)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<([^>\s]+)>/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractUrlFromMarkdownValue(raw) {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  const mdLink = str.match(/\((https?:\/\/[^)\s]+)\)/i);
  if (mdLink) return sanitizeUrl(mdLink[1]);
  const bareUrl = str.match(/https?:\/\/[^\s)>\]"'`,;]+/i);
  if (bareUrl) {
    return sanitizeUrl(bareUrl[0].replace(/[.,;!?]+$/, ''));
  }
  const relMatch = str.match(/(\.{1,2}\/[^\s)>]+|assets\/[^\s)>]+)/i);
  if (relMatch) return sanitizeUrl(relMatch[1]);
  return '';
}

function isPlaceholderValue(val) {
  const trimmed = String(val ?? '').trim();
  return !trimmed || /^<[^>]+>$/.test(trimmed) || /^(?:n\/a|none|not specified|unknown|-|—)$/i.test(trimmed);
}

function parseMetaLine(line) {
  const match = line.match(/^(?:[-*+]\s+)?\*\*([^:*]+?)\s*:?\*\*\s*:?\s*(.+)$/) ||
    line.match(/^(?:[-*+]\s+)?([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9\s/()&-]{1,48}):\s*(.+)$/);
  if (!match) return null;
  const key = match[1].trim().toLowerCase();
  const value = match[2].trim();
  if (!value || isPlaceholderValue(value)) return null;
  return { key, value };
}

function formatNoteSectionBlock(heading, lines) {
  const cleanedLines = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^---+$/.test(trimmed)) continue;
    const subMatch = trimmed.match(/^###+\s+(.+)$/);
    if (subMatch) {
      cleanedLines.push(`${stripInlineMarkdown(subMatch[1])}:`);
      continue;
    }
    const bulletMatch = trimmed.match(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/);
    if (bulletMatch) {
      cleanedLines.push(`- ${stripInlineMarkdown(bulletMatch[1])}`);
      continue;
    }
    cleanedLines.push(stripInlineMarkdown(trimmed));
  }
  if (!cleanedLines.length) return '';
  return `${heading}:\n${cleanedLines.join('\n')}`;
}

export function parseRecipeFromMarkdown(rawMarkdown) {
  const text = String(rawMarkdown ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');

  let title = '';
  const summaryLines = [];
  let prepTime = 0;
  let cookTime = 0;
  let totalTime = 0;
  let servings = 4;
  let hasServings = false;
  let tags = [];
  let image = '';
  let sourceUrl = '';
  const extraMetaNotes = [];
  const ingredients = [];
  const instructions = [];
  const noteBlocks = [];

  // Track sections split by ## headings
  let currentSection = 'header';
  let currentSectionTitle = '';
  let currentSectionLines = [];
  let sawAnyRecipeSection = false;
  let pendingPhaseLabel = '';

  const flushNoteSection = () => {
    if (!currentSectionTitle || !currentSectionLines.length) return;
    const block = formatNoteSectionBlock(currentSectionTitle, currentSectionLines);
    if (block) noteBlocks.push(block);
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (/^---+$/.test(line) || /^\*\*\*+$/.test(line)) continue;

    // H1 = Recipe Title (only take the first)
    const h1Match = line.match(/^#\s+(.+)$/);
    if (h1Match && !title) {
      const candidate = stripInlineMarkdown(h1Match[1]);
      if (!isPlaceholderValue(candidate)) {
        title = candidate;
      }
      continue;
    }

    // H2 = Major Section
    const h2Match = line.match(/^##\s+(.+)$/);
    if (h2Match) {
      if (currentSection === 'notes') flushNoteSection();
      currentSectionTitle = stripInlineMarkdown(h2Match[1]);
      currentSectionLines = [];
      pendingPhaseLabel = '';

      const lower = currentSectionTitle.toLowerCase();
      if (/^(?:ingredients?|ingredienser|what you(?:'ll)? need|shopping list)\b/i.test(lower)) {
        currentSection = 'ingredients';
        sawAnyRecipeSection = true;
      } else if (/^(?:instructions?|directions?|method|preparation|steps?|how to make|instruktioner|g[oö]r s[aå] h[aä]r|tillagning)\b/i.test(lower)) {
        currentSection = 'instructions';
        sawAnyRecipeSection = true;
      } else {
        currentSection = 'notes';
      }
      continue;
    }

    if (!line) {
      if (currentSection === 'notes' && currentSectionLines.length) {
        currentSectionLines.push('');
      }
      continue;
    }

    if (currentSection === 'header') {
      if (line.startsWith('>')) {
        const quote = stripInlineMarkdown(line.replace(/^>+\s*/, ''));
        if (quote && !isPlaceholderValue(quote)) summaryLines.push(quote);
        continue;
      }

      const meta = parseMetaLine(line);
      if (meta) {
        const { key, value } = meta;
        if (/^source\b|^url\b|^k[aä]lla\b/.test(key)) {
          const extracted = extractUrlFromMarkdownValue(value);
          if (extracted && !sourceUrl) sourceUrl = extracted;
        } else if (/^author\b|^f[oö]rfattare\b/.test(key)) {
          extraMetaNotes.push(`Author: ${stripInlineMarkdown(value)}`);
        } else if (/^(?:servings|yield|serves|portioner)\b/.test(key)) {
          servings = parseServingsCount(value);
          hasServings = true;
        } else if (/^prep\b|^f[oö]rberedelse/.test(key)) {
          prepTime = parseIsoDurationToMinutes(value) || prepTime;
        } else if (/^(?:cook|bake|tillagning)\b/.test(key)) {
          cookTime = parseIsoDurationToMinutes(value) || cookTime;
        } else if (/^passive\b|^rest\b|^chill\b|^rise\b|^vila\b/.test(key)) {
          extraMetaNotes.push(`Passive Time: ${stripInlineMarkdown(value)}`);
        } else if (/^total\b|^totaltid\b/.test(key)) {
          totalTime = parseIsoDurationToMinutes(value) || totalTime;
        } else if (/^(?:tags?|categor(?:y|ies)|taggar|kategorier)\b/.test(key)) {
          tags = stripInlineMarkdown(value)
            .split(/[,;|]/)
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 8);
        } else if (/^(?:image|photo|bild)\b/.test(key)) {
          const extracted = extractUrlFromMarkdownValue(value);
          if (extracted && !image) image = extracted;
        }
        // Intentionally skip Saved / Language metadata lines from notes
        continue;
      }

      if (!summaryLines.length && !line.startsWith('-') && !line.startsWith('*') && line.length > 20 && line.length < 300) {
        summaryLines.push(stripInlineMarkdown(line));
      }
      continue;
    }

    if (currentSection === 'ingredients') {
      const h3Match = line.match(/^###+\s+(.+)$/);
      if (h3Match) {
        const groupName = stripInlineMarkdown(h3Match[1]).replace(/:+$/, '');
        if (groupName && !isPlaceholderValue(groupName)) {
          ingredients.push(`${groupName}:`);
        }
        continue;
      }
      const cleanedIng = stripInlineMarkdown(
        line.replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
      );
      if (cleanedIng && !isPlaceholderValue(cleanedIng)) {
        ingredients.push(cleanedIng);
      }
      continue;
    }

    if (currentSection === 'instructions') {
      const h3Match = line.match(/^###+\s+(.+)$/);
      if (h3Match) {
        const phase = stripInlineMarkdown(h3Match[1]).replace(/:+$/, '');
        pendingPhaseLabel = phase && !isPlaceholderValue(phase) ? phase : '';
        continue;
      }

      const isStepStart = /^(?:step\s*\d+[:.)]?|\d+[.)]|[-*+])\s+/i.test(line);
      const cleanedStep = stripInlineMarkdown(
        line.replace(/^(?:step\s*\d+[:.)]?|\d+[.)]|[-*+])\s+(?:\[[ xX]\]\s+)?/i, '')
      );
      if (!cleanedStep || isPlaceholderValue(cleanedStep)) continue;

      if (isStepStart || instructions.length === 0) {
        const stepText = pendingPhaseLabel
          ? `${pendingPhaseLabel} — ${cleanedStep}`
          : cleanedStep;
        pendingPhaseLabel = '';
        instructions.push(stepText);
      } else {
        // Continuation line belonging to the previous step
        instructions[instructions.length - 1] += ` ${cleanedStep}`;
      }
      continue;
    }

    if (currentSection === 'notes') {
      currentSectionLines.push(line);
    }
  }

  if (currentSection === 'notes') flushNoteSection();

  if (!sawAnyRecipeSection || (ingredients.length === 0 && instructions.length === 0)) {
    const fallback = parseRecipeFromPlainText(text);
    return {
      ...fallback,
      parserUsed: 'Markdown Fallback Parser',
      title: title || fallback.title,
      summary: summaryLines.join(' ').trim() || fallback.summary,
      image: image || fallback.image,
      prepTime: prepTime || fallback.prepTime,
      cookTime: cookTime || (totalTime && !prepTime ? totalTime : fallback.cookTime),
      servings: hasServings ? servings : fallback.servings,
      tags: tags.length ? tags : fallback.tags,
      sourceUrl: sourceUrl || fallback.sourceUrl,
      notes: [...extraMetaNotes, ...noteBlocks].filter(Boolean).join('\n\n'),
    };
  }

  if (!cookTime && !prepTime && totalTime) {
    cookTime = totalTime;
  }

  const allNotes = [...extraMetaNotes, ...noteBlocks].filter(Boolean).join('\n\n');

  return {
    parserUsed: 'Markdown Recipe File',
    title: title || 'Imported Recipe',
    summary: summaryLines.join(' ').trim().slice(0, 360),
    image,
    prepTime,
    cookTime,
    servings,
    tags,
    ingredients,
    instructions,
    sourceUrl,
    notes: allNotes,
  };
}

export function parseRecipeFromFile(fileName, rawContent) {
  const lowerName = String(fileName || '').toLowerCase();
  const content = String(rawContent ?? '').replace(/^\uFEFF/, '');
  if (!content.trim()) {
    throw new Error('The selected file is empty.');
  }

  if (lowerName.endsWith('.json')) {
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error('Could not parse JSON file. Please check that the file is valid JSON.');
    }
    if (parsed && Array.isArray(parsed.recipes)) {
      throw new Error(
        'This looks like a full recipes.json backup file. Use Settings → Import JSON to restore multiple recipes.'
      );
    }
    if (Array.isArray(parsed)) {
      throw new Error(
        'This JSON file contains a list of recipes. Use Settings → Import JSON to restore multiple recipes.'
      );
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('JSON file does not contain a valid recipe object.');
    }
    return {
      parserUsed: 'JSON Recipe File',
      title: String(parsed.title || parsed.name || 'Imported Recipe').trim(),
      summary: String(parsed.summary || parsed.description || '').trim(),
      image: sanitizeUrl(parsed.image || ''),
      prepTime: parseIsoDurationToMinutes(parsed.prepTime),
      cookTime: parseIsoDurationToMinutes(parsed.cookTime),
      servings: parseServingsCount(parsed.servings ?? parsed.recipeYield),
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.map((t) => String(t).trim()).filter(Boolean)
        : [],
      ingredients: Array.isArray(parsed.ingredients)
        ? parsed.ingredients.map((i) => String(i).trim()).filter(Boolean)
        : [],
      instructions: Array.isArray(parsed.instructions)
        ? parsed.instructions.map((s) => String(s).trim()).filter(Boolean)
        : [],
      sourceUrl: sanitizeUrl(parsed.sourceUrl || ''),
      notes: String(parsed.notes || '').trim(),
    };
  }

  if (lowerName.endsWith('.md') || lowerName.endsWith('.markdown') || /^#\s+/m.test(content) || /^##\s+(?:ingredients?|instructions?|ingredienser|instruktioner)/im.test(content)) {
    return parseRecipeFromMarkdown(content);
  }

  if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
    return parseRecipeFromHtml(content);
  }

  return {
    ...parseRecipeFromPlainText(content),
    parserUsed: 'Text Recipe File',
  };
}

export async function fetchAndParseRecipeUrl(url, corsProxyTemplate) {
  const safeUrl = sanitizeUrl(url);
  if (!safeUrl || (!safeUrl.startsWith('http://') && !safeUrl.startsWith('https://'))) {
    throw new Error('Please enter a valid http:// or https:// recipe URL.');
  }

  // 1. Direct fetch attempt first
  try {
    const html = await fetchWithTimeout(safeUrl, 7000);
    const parsed = parseRecipeFromHtml(html, safeUrl);
    return { recipe: parsed, transport: 'Direct fetch' };
  } catch (directErr) {
    // 2. Fallback to configurable CORS proxy
    const proxyUrl = buildCorsProxyUrl(corsProxyTemplate, safeUrl);
    if (!proxyUrl) {
      throw new Error(`Direct fetch blocked (${directErr.message}) and no CORS proxy is configured.`);
    }

    try {
      const html = await fetchWithTimeout(proxyUrl, 12000);
      const parsed = parseRecipeFromHtml(html, safeUrl);
      return { recipe: parsed, transport: 'CORS proxy' };
    } catch (proxyErr) {
      throw new Error(
        `Could not fetch page directly or via CORS proxy (${proxyErr.message}). Paste the page HTML or recipe text below instead.`
      );
    }
  }
}

export async function resolveGooglePhotosImageUrl(shareUrl, corsProxyTemplate) {
  const safeUrl = sanitizeUrl(shareUrl);
  if (!safeUrl || (!safeUrl.startsWith('http://') && !safeUrl.startsWith('https://'))) {
    throw new Error('Please enter a valid Google Photos share link.');
  }

  const proxyUrl = buildCorsProxyUrl(corsProxyTemplate, safeUrl);
  if (!proxyUrl) {
    throw new Error('No CORS proxy is configured in Settings, so this share link cannot be resolved automatically.');
  }

  let html = '';
  try {
    html = await fetchWithTimeout(proxyUrl, 12000);
  } catch (err) {
    throw new Error(`Could not read the Google Photos share page (${err.message}). Try using Upload Photo instead.`);
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const candidates = [
    doc.querySelector('meta[property="og:image"]')?.getAttribute('content'),
    doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content'),
    doc.querySelector('link[rel="image_src"]')?.getAttribute('href'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const cleaned = upgradeGoogleImageSize(decodeHtmlEntities(candidate).trim(), 1200);
    if (/^https?:\/\/[^/]*(?:googleusercontent\.com|ggpht\.com)\//i.test(cleaned)) {
      const sanitized = sanitizeUrl(cleaned);
      if (sanitized) return sanitized;
    }
  }

  // Fallback scan in raw HTML for a lh3.googleusercontent.com/pw/ URL
  const pwMatch = html.match(/https:\/\/lh\d+\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]+/);
  if (pwMatch) {
    return `${pwMatch[0]}=w1200`;
  }

  throw new Error(
    'Could not find a direct photo URL on that Google Photos page. Make sure the link is a public share link (not a private browser URL), or use Upload Photo instead.'
  );
}
