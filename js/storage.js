import { base64ToUtf8, generateId, sanitizeUrl, utf8ToBase64 } from './utils.js';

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
  editorMode: 'auto', // 'auto' | 'owner' | 'reader'
  showTags: true,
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
    updatedAt: raw?.updatedAt || '1970-01-01T00:00:00.000Z',
  };
}

export function createEmptyOverlay() {
  return {
    overrides: {},
    deletedIds: [],
    dirtyIds: [],
    favorites: {},
    notes: {},
    pendingPagesSyncAt: '',
    publicReadOnlyOverride: null,
  };
}

export function loadLocalOverlay() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyOverlay();
    const parsed = JSON.parse(raw);
    return {
      overrides: parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
      deletedIds: Array.isArray(parsed.deletedIds) ? parsed.deletedIds : [],
      dirtyIds: Array.isArray(parsed.dirtyIds) ? parsed.dirtyIds : [],
      favorites: parsed.favorites && typeof parsed.favorites === 'object' ? parsed.favorites : {},
      notes: parsed.notes && typeof parsed.notes === 'object' ? parsed.notes : {},
      pendingPagesSyncAt: String(parsed.pendingPagesSyncAt || ''),
      publicReadOnlyOverride:
        typeof parsed.publicReadOnlyOverride === 'boolean' ? parsed.publicReadOnlyOverride : null,
    };
  } catch {
    return createEmptyOverlay();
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

function parseCatalogJson(data, defaultIsStarter = true) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.recipes) ? data.recipes : [];
  return {
    updatedAt: String(data?.updatedAt || ''),
    publicReadOnly: Boolean(data?.publicReadOnly),
    recipes: list.map((item) => normalizeRecipe({ ...item, isStarter: item.isStarter ?? defaultIsStarter })),
  };
}

export async function fetchStarterCatalog() {
  try {
    const response = await fetch(`./recipes.json?v=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return { updatedAt: '', publicReadOnly: false, recipes: [] };
    const data = await response.json();
    return parseCatalogJson(data, true);
  } catch {
    return { updatedAt: '', publicReadOnly: false, recipes: [] };
  }
}

export function reconcileOverlayWithRemote(remoteCatalog, overlay) {
  const remoteUpdatedAt = remoteCatalog?.updatedAt || '';
  const pendingAt = overlay?.pendingPagesSyncAt || '';

  // If remote catalog has caught up to (or surpassed) our last sync, prune non-dirty local shadows
  if (pendingAt && remoteUpdatedAt && remoteUpdatedAt >= pendingAt) {
    const dirtySet = new Set(overlay.dirtyIds || []);
    const nextOverrides = {};
    for (const [id, rec] of Object.entries(overlay.overrides || {})) {
      if (dirtySet.has(id)) {
        nextOverrides[id] = rec;
      }
    }
    const nextOverlay = {
      ...overlay,
      overrides: nextOverrides,
      pendingPagesSyncAt: '',
      publicReadOnlyOverride: dirtySet.size > 0 ? overlay.publicReadOnlyOverride : null,
    };
    saveLocalOverlay(nextOverlay);
    return nextOverlay;
  }

  return overlay;
}

export function mergeRecipes(remoteList, overlay) {
  const deletedSet = new Set(overlay.deletedIds || []);
  const dirtySet = new Set(overlay.dirtyIds || []);
  const overrides = overlay.overrides || {};
  const favoritesMap = overlay.favorites || {};
  const notesMap = overlay.notes || {};
  const remoteMap = new Map(remoteList.map((r) => [r.id, r]));
  const waitingForPagesRebuild = Boolean(overlay.pendingPagesSyncAt);

  const merged = [];
  const seenIds = new Set();

  // 1. Local custom recipes (either dirty, or waiting for GitHub Pages rebuild after sync)
  const customRecipes = Object.values(overrides)
    .filter((r) => {
      if (!r || remoteMap.has(r.id) || deletedSet.has(r.id)) return false;
      return dirtySet.has(r.id) || waitingForPagesRebuild;
    })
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

  // 2. Remote recipes merged with newer local overrides
  for (const remote of remoteList) {
    if (deletedSet.has(remote.id) || seenIds.has(remote.id)) continue;

    const localOverride = overrides[remote.id];
    let chosen = remote;
    if (localOverride) {
      const localTime = String(localOverride.updatedAt || '');
      const remoteTime = String(remote.updatedAt || '');
      if (dirtySet.has(remote.id) || waitingForPagesRebuild || localTime >= remoteTime) {
        chosen = normalizeRecipe({ ...localOverride, isStarter: remote.isStarter });
      }
    } else {
      chosen = normalizeRecipe(remote);
    }

    if (Object.prototype.hasOwnProperty.call(favoritesMap, chosen.id)) {
      chosen.favorite = Boolean(favoritesMap[chosen.id]);
    }
    if (Object.prototype.hasOwnProperty.call(notesMap, chosen.id)) {
      chosen.notes = String(notesMap[chosen.id]);
    }
    merged.push(chosen);
    seenIds.add(chosen.id);
  }

  return merged;
}

export function getUnsyncedChangesCount(overlay) {
  const dirtyCount = new Set(overlay?.dirtyIds || []).size;
  const deletedCount = new Set(overlay?.deletedIds || []).size;
  const visibilityPending = typeof overlay?.publicReadOnlyOverride === 'boolean' ? 1 : 0;
  return dirtyCount + deletedCount + visibilityPending;
}

export function isRecipeUnsynced(id, overlay) {
  return (overlay?.dirtyIds || []).includes(id);
}

export function resolveEditorAccess(settings, remoteCatalog, overlay) {
  const effectivePublicReadOnly =
    typeof overlay?.publicReadOnlyOverride === 'boolean'
      ? overlay.publicReadOnlyOverride
      : Boolean(remoteCatalog?.publicReadOnly);

  if (settings?.editorMode === 'reader') {
    return { canEdit: false, publicReadOnly: effectivePublicReadOnly, reason: 'reader-preview' };
  }
  if (settings?.editorMode === 'owner' || isGitHubSyncConfigured(settings)) {
    return { canEdit: true, publicReadOnly: effectivePublicReadOnly, reason: 'owner' };
  }
  return {
    canEdit: !effectivePublicReadOnly,
    publicReadOnly: effectivePublicReadOnly,
    reason: effectivePublicReadOnly ? 'public-readonly' : 'default',
  };
}

export function buildExportPayload(recipes, options = {}) {
  const timestamp = options.updatedAt || new Date().toISOString();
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
    updatedAt: r.updatedAt || timestamp,
  }));

  return JSON.stringify(
    {
      version: 1,
      updatedAt: timestamp,
      publicReadOnly: Boolean(options.publicReadOnly),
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

function parseGitHubCoords(settings) {
  const ownerRepo = String(settings.githubOwnerRepo || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\/+$/, '');
  const parts = ownerRepo.split('/').filter(Boolean);
  if (parts.length !== 2) {
    throw new Error('Repository must be formatted as "owner/repo".');
  }
  const [owner, repo] = parts;
  const branch = String(settings.githubBranch || 'main').trim() || 'main';
  const filePath = String(settings.githubPath || 'recipes.json').trim().replace(/^\/+/, '') || 'recipes.json';
  const token = String(settings.githubToken || '').trim();
  const encodedPath = filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
  return { owner, repo, branch, filePath, token, apiBase };
}

export async function pullCatalogFromGitHub(settings) {
  const { branch, token, apiBase } = parseGitHubCoords(settings);
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}&_=${Date.now()}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.message || `GitHub fetch failed (${res.status}).`);
  }
  const data = await res.json();
  const text = base64ToUtf8(data.content || '');
  const parsed = JSON.parse(text);
  return parseCatalogJson(parsed, true);
}

export async function syncRecipesToGitHub(recipes, settings, options = {}) {
  const { branch, filePath, token, apiBase } = parseGitHubCoords(settings);
  if (!token) {
    throw new Error('A GitHub Personal Access Token is required to sync.');
  }

  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };

  let existingSha;
  const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });

  if (getRes.ok) {
    const existingData = await getRes.json();
    existingSha = existingData.sha;
  } else if (getRes.status !== 404) {
    const errBody = await getRes.json().catch(() => ({}));
    throw new Error(errBody.message || `GitHub lookup failed (${getRes.status}).`);
  }

  const syncedAt = new Date().toISOString();
  const contentString = `${buildExportPayload(recipes, {
    updatedAt: syncedAt,
    publicReadOnly: Boolean(options.publicReadOnly),
  })}\n`;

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
    syncedAt,
  };
}

export async function uploadImageToGitHub(base64Content, filename, settings) {
  const { owner, repo, branch, filePath, token } = parseGitHubCoords(settings);
  if (!token) {
    throw new Error('A GitHub Personal Access Token is required to upload photos.');
  }

  const cleanName = String(filename || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-');
  if (!cleanName) {
    throw new Error('Invalid image filename.');
  }

  const dirPrefix = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/') + 1) : '';
  const targetRepoPath = `${dirPrefix}assets/recipes/${cleanName}`;
  const encodedPath = targetRepoPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;

  const cleanBase64 = String(base64Content || '').replace(/^data:image\/[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!cleanBase64) {
    throw new Error('Image content is empty.');
  }

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: `Add recipe photo ${cleanName}`,
      content: cleanBase64,
      branch,
    }),
  });

  if (!putRes.ok) {
    const errBody = await putRes.json().catch(() => ({}));
    throw new Error(errBody.message || `GitHub photo upload failed (${putRes.status}).`);
  }

  const result = await putRes.json();
  return {
    path: `./assets/recipes/${cleanName}`,
    commitUrl: result?.commit?.html_url || '',
  };
}
