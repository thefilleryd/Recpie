import { generateId, sanitizeUrl, utf8ToBase64 } from './utils.js';

const STORAGE_KEY = 'hearth_recipe_book_v1';
const SETTINGS_KEY = 'hearth_recipe_settings_v1';

export const DEFAULT_SETTINGS = {
  theme: 'auto',
  corsProxy: 'https://api.allorigins.win/raw?url={url}',
  githubOwnerRepo: '',
  githubBranch: 'main',
  githubPath: 'recipes.json',
  githubToken: '',
  lastSyncedAt: '',
};

export function normalizeRecipe(raw) {
  const title = String(raw?.title ?? '').trim() || 'Untitled Recipe';
  const ingredients = Array.isArray(raw?.ingredients)
    ? raw.ingredients.map((i) => String(i).trim()).filter(Boolean)
    : String(raw?.ingredients ?? '')
        .split('\n')
        .map((i) => i.trim())
        .filter(Boolean);

  const instructions = Array.isArray(raw?.instructions)
    ? raw.instructions.map((s) => String(s).trim()).filter(Boolean)
    : String(raw?.instructions ?? '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

  const tags = Array.isArray(raw?.tags)
    ? raw.tags.map((t) => String(t).trim()).filter(Boolean)
    : String(raw?.tags ?? '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

  const servingsNum = Number(raw?.servings);

  return {
    id: String(raw?.id ?? '').trim() || generateId(title),
    title,
    summary: String(raw?.summary ?? '').trim(),
    image: sanitizeUrl(raw?.image ?? ''),
    prepTime: Math.max(0, Math.round(Number(raw?.prepTime) || 0)),
    cookTime: Math.max(0, Math.round(Number(raw?.cookTime) || 0)),
    servings: Number.isFinite(servingsNum) && servingsNum > 0 ? Math.round(servingsNum) : 4,
    tags: Array.from(new Set(tags)),
    ingredients,
    instructions,
    sourceUrl: sanitizeUrl(raw?.sourceUrl ?? ''),
    notes: String(raw?.notes ?? ''),
    favorite: Boolean(raw?.favorite),
    isStarter: Boolean(raw?.isStarter),
    updatedAt: raw?.updatedAt || new Date().toISOString(),
  };
}

export function loadLocalOverlay() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { overrides: {}, deletedIds: [], favorites: {}, notes: {} };
    }
    const parsed = JSON.parse(raw);
    return {
      overrides: parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
      deletedIds: Array.isArray(parsed.deletedIds) ? parsed.deletedIds : [],
      favorites: parsed.favorites && typeof parsed.favorites === 'object' ? parsed.favorites : {},
      notes: parsed.notes && typeof parsed.notes === 'object' ? parsed.notes : {},
    };
  } catch {
    return { overrides: {}, deletedIds: [], favorites: {}, notes: {} };
  }
}

export function saveLocalOverlay(overlay) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(overlay));
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  const merged = { ...DEFAULT_SETTINGS, ...settings };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
  return merged;
}

export async function fetchStarterRecipes() {
  try {
    const response = await fetch('./recipes.json', { cache: 'no-cache' });
    if (!response.ok) return [];
    const data = await response.json();
    const list = Array.isArray(data) ? data : Array.isArray(data?.recipes) ? data.recipes : [];
    return list.map((item) => normalizeRecipe({ ...item, isStarter: item.isStarter ?? true }));
  } catch {
    return [];
  }
}

export function mergeRecipes(starterList, overlay) {
  const deletedSet = new Set(overlay.deletedIds || []);
  const overrides = overlay.overrides || {};
  const favoritesMap = overlay.favorites || {};
  const notesMap = overlay.notes || {};

  const merged = [];
  const seenIds = new Set();

  // User-created recipes first (not in starterList)
  const starterIds = new Set(starterList.map((r) => r.id));
  const customRecipes = Object.values(overrides)
    .filter((r) => r && !starterIds.has(r.id) && !deletedSet.has(r.id))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

  for (const custom of customRecipes) {
    const normalized = normalizeRecipe(custom);
    if (Object.prototype.hasOwnProperty.call(favoritesMap, normalized.id)) {
      normalized.favorite = Boolean(favoritesMap[normalized.id]);
    }
    if (Object.prototype.hasOwnProperty.call(notesMap, normalized.id)) {
      normalized.notes = String(notesMap[normalized.id]);
    }
    merged.push(normalized);
    seenIds.add(normalized.id);
  }

  for (const starter of starterList) {
    if (deletedSet.has(starter.id) || seenIds.has(starter.id)) continue;
    const base = overrides[starter.id] ? normalizeRecipe({ ...overrides[starter.id], isStarter: true }) : starter;
    if (Object.prototype.hasOwnProperty.call(favoritesMap, base.id)) {
      base.favorite = Boolean(favoritesMap[base.id]);
    }
    if (Object.prototype.hasOwnProperty.call(notesMap, base.id)) {
      base.notes = String(notesMap[base.id]);
    }
    merged.push(base);
    seenIds.add(base.id);
  }

  return merged;
}

export function buildExportPayload(recipes) {
  const cleanRecipes = recipes.map((r) => ({
    id: r.id,
    title: r.title,
    summary: r.summary,
    image: r.image,
    prepTime: r.prepTime,
    cookTime: r.cookTime,
    servings: r.servings,
    tags: r.tags,
    ingredients: r.ingredients,
    instructions: r.instructions,
    sourceUrl: r.sourceUrl,
    notes: r.notes,
    favorite: Boolean(r.favorite),
    isStarter: Boolean(r.isStarter),
  }));

  return JSON.stringify(
    {
      version: 1,
      updatedAt: new Date().toISOString(),
      recipes: cleanRecipes,
    },
    null,
    2
  );
}

export function parseImportedJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.recipes) ? parsed.recipes : null;
  if (!rawList) {
    throw new Error('Invalid JSON format. Expected an array or an object with a "recipes" array.');
  }
  return rawList.map((item) => normalizeRecipe(item));
}

export function isGitHubSyncConfigured(settings) {
  return Boolean(
    settings?.githubOwnerRepo?.trim() &&
      settings.githubOwnerRepo.includes('/') &&
      settings?.githubToken?.trim()
  );
}

export async function syncRecipesToGitHub(recipes, settings) {
  const ownerRepo = String(settings.githubOwnerRepo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  const parts = ownerRepo.split('/').filter(Boolean);
  if (parts.length !== 2) {
    throw new Error('Repository must be formatted as "owner/repo".');
  }
  const [owner, repo] = parts;
  const branch = String(settings.githubBranch || 'main').trim() || 'main';
  const filePath = String(settings.githubPath || 'recipes.json').trim().replace(/^\/+/, '') || 'recipes.json';
  const token = String(settings.githubToken || '').trim();

  if (!token) {
    throw new Error('A GitHub Personal Access Token is required to sync.');
  }

  const encodedPath = filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;

  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };

  let existingSha;
  const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, {
    method: 'GET',
    headers,
  });

  if (getRes.ok) {
    const existingData = await getRes.json();
    existingSha = existingData.sha;
  } else if (getRes.status !== 404) {
    const errBody = await getRes.json().catch(() => ({}));
    throw new Error(errBody.message || `GitHub lookup failed (${getRes.status}).`);
  }

  const contentString = `${buildExportPayload(recipes)}\n`;
  const putBody = {
    message: `Update ${filePath} (${recipes.length} recipes)`,
    content: utf8ToBase64(contentString),
    branch,
  };
  if (existingSha) {
    putBody.sha = existingSha;
  }

  const putRes = await fetch(apiBase, {
    method: 'PUT',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(putBody),
  });

  if (!putRes.ok) {
    const errBody = await putRes.json().catch(() => ({}));
    throw new Error(errBody.message || `GitHub commit failed (${putRes.status}).`);
  }

  const result = await putRes.json();
  return {
    commitSha: result?.commit?.sha || '',
    commitUrl: result?.commit?.html_url || '',
    syncedAt: new Date().toISOString(),
  };
}
