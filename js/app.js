import {
  escapeHtml,
  sanitizeUrl,
  classifyImageUrl,
  upgradeGoogleImageSize,
  normalizeUrl,
  generateId,
  formatDuration,
  formatTotalTime,
  formatIngredientLine,
} from './utils.js';
import {
  parseRecipeFromHtml,
  parseRecipeFromPlainText,
  parseRecipeFromFile,
  fetchAndParseRecipeUrl,
  resolveGooglePhotosImageUrl,
} from './parsers.js';
import {
  normalizeRecipe,
  createEmptyOverlay,
  loadLocalOverlay,
  saveLocalOverlay,
  loadSettings,
  saveSettings,
  fetchStarterCatalog,
  reconcileOverlayWithRemote,
  mergeRecipes,
  getUnsyncedChangesCount,
  isRecipeUnsynced,
  resolveEditorAccess,
  buildExportPayload,
  parseImportedJson,
  isGitHubSyncConfigured,
  pullCatalogFromGitHub,
  syncRecipesToGitHub,
  uploadImageToGitHub,
} from './storage.js';
import { WakeLockManager } from './wakeLock.js';

const PLACEHOLDER_IMAGE = './assets/recipes/placeholder.svg';
const uploadedImagePreviews = new Map();

function resolveDisplayImageSrc(imageSrc) {
  const safe = sanitizeUrl(imageSrc);
  if (!safe) return '';
  return uploadedImagePreviews.get(safe) || safe;
}

const state = {
  remoteCatalog: { updatedAt: '', publicReadOnly: false, recipes: [] },
  overlay: loadLocalOverlay(),
  recipes: [],
  settings: loadSettings(),
  searchQuery: '',
  activeFilter: 'All',
  currentRecipeId: null,
  cookingSession: {
    recipeId: null,
    targetServings: 4,
    unitMode: 'original',
    checkedIngredients: new Set(),
    activeStep: null,
  },
  wakeLockStatus: { supported: false, active: false, wanted: false },
  lastFocusedElement: null,
  activeModalId: null,
};

const wakeLock = new WakeLockManager((status) => {
  state.wakeLockStatus = status;
  updateWakeLockButtonUI();
});

const dom = {
  mainContent: document.getElementById('mainContent'),
  headerPullBtn: document.getElementById('headerPullBtn'),
  headerSyncBtn: document.getElementById('headerSyncBtn'),
  headerSyncLabel: document.getElementById('headerSyncLabel'),
  openAddModalBtn: document.getElementById('openAddModalBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  footerStatusText: document.getElementById('footerStatusText'),
  footerEditorToggleBtn: document.getElementById('footerEditorToggleBtn'),
  toastRegion: document.getElementById('toastRegion'),

  // Recipe Modal
  recipeModalBackdrop: document.getElementById('recipeModalBackdrop'),
  recipeModal: document.getElementById('recipeModal'),
  recipeModalTitle: document.getElementById('recipeModalTitle'),
  importSection: document.getElementById('importSection'),
  importUrlInput: document.getElementById('importUrlInput'),
  fetchUrlBtn: document.getElementById('fetchUrlBtn'),
  duplicateUrlWarning: document.getElementById('duplicateUrlWarning'),
  duplicateUrlText: document.getElementById('duplicateUrlText'),
  openDuplicateRecipeBtn: document.getElementById('openDuplicateRecipeBtn'),
  urlImportStatus: document.getElementById('urlImportStatus'),
  pasteHtmlFallbackDetails: document.getElementById('pasteHtmlFallbackDetails'),
  pasteHtmlInput: document.getElementById('pasteHtmlInput'),
  parsePastedHtmlBtn: document.getElementById('parsePastedHtmlBtn'),
  recipeFileDropzone: document.getElementById('recipeFileDropzone'),
  importRecipeFileInput: document.getElementById('importRecipeFileInput'),
  fileImportStatus: document.getElementById('fileImportStatus'),
  fileDuplicateUrlWarning: document.getElementById('fileDuplicateUrlWarning'),
  fileDuplicateUrlText: document.getElementById('fileDuplicateUrlText'),
  openFileDuplicateRecipeBtn: document.getElementById('openFileDuplicateRecipeBtn'),
  importPlainTextInput: document.getElementById('importPlainTextInput'),
  parsePlainTextBtn: document.getElementById('parsePlainTextBtn'),
  parseSuccessBanner: document.getElementById('parseSuccessBanner'),
  recipeForm: document.getElementById('recipeForm'),
  formRecipeId: document.getElementById('formRecipeId'),
  formTitle: document.getElementById('formTitle'),
  formSummary: document.getElementById('formSummary'),
  formPrepTime: document.getElementById('formPrepTime'),
  formCookTime: document.getElementById('formCookTime'),
  formServings: document.getElementById('formServings'),
  formTags: document.getElementById('formTags'),
  formImage: document.getElementById('formImage'),
  formImageUploadLabel: document.getElementById('formImageUploadLabel'),
  formImageFileInput: document.getElementById('formImageFileInput'),
  formImageNotice: document.getElementById('formImageNotice'),
  formImageNoticeText: document.getElementById('formImageNoticeText'),
  resolveGooglePhotosBtn: document.getElementById('resolveGooglePhotosBtn'),
  formImagePreviewWrap: document.getElementById('formImagePreviewWrap'),
  formImagePreview: document.getElementById('formImagePreview'),
  formIngredients: document.getElementById('formIngredients'),
  formInstructions: document.getElementById('formInstructions'),
  formSourceUrl: document.getElementById('formSourceUrl'),
  formNotes: document.getElementById('formNotes'),
  formValidationError: document.getElementById('formValidationError'),
  saveRecipeBtn: document.getElementById('saveRecipeBtn'),

  // Settings Modal
  settingsModalBackdrop: document.getElementById('settingsModalBackdrop'),
  settingsModal: document.getElementById('settingsModal'),
  settingPublicReadOnly: document.getElementById('settingPublicReadOnly'),
  settingEditorMode: document.getElementById('settingEditorMode'),
  settingTheme: document.getElementById('settingTheme'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  importJsonInput: document.getElementById('importJsonInput'),
  restoreStartersBtn: document.getElementById('restoreStartersBtn'),
  backupStatus: document.getElementById('backupStatus'),
  settingCorsProxy: document.getElementById('settingCorsProxy'),
  settingGithubRepo: document.getElementById('settingGithubRepo'),
  settingGithubBranch: document.getElementById('settingGithubBranch'),
  settingGithubPath: document.getElementById('settingGithubPath'),
  settingGithubToken: document.getElementById('settingGithubToken'),
  toggleTokenVisibilityBtn: document.getElementById('toggleTokenVisibilityBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  pullGithubNowBtn: document.getElementById('pullGithubNowBtn'),
  syncGithubNowBtn: document.getElementById('syncGithubNowBtn'),
  discardLocalChangesBtn: document.getElementById('discardLocalChangesBtn'),
  githubSyncStatus: document.getElementById('githubSyncStatus'),

  // Confirm Modal
  confirmModalBackdrop: document.getElementById('confirmModalBackdrop'),
  confirmModal: document.getElementById('confirmModal'),
  confirmModalTitle: document.getElementById('confirmModalTitle'),
  confirmModalDesc: document.getElementById('confirmModalDesc'),
  confirmCancelBtn: document.getElementById('confirmCancelBtn'),
  confirmProceedBtn: document.getElementById('confirmProceedBtn'),
};

function getEditorAccess() {
  return resolveEditorAccess(state.settings, state.remoteCatalog, state.overlay);
}

function rebuildRecipes() {
  state.recipes = mergeRecipes(state.remoteCatalog.recipes, state.overlay);
}

function showToast(message) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  dom.toastRegion.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3400);
}

function syncThemeSliderUI(theme) {
  const valid = ['auto', 'light', 'dark'].includes(theme) ? theme : 'auto';
  if (!dom.settingTheme) return;
  dom.settingTheme.setAttribute('data-value', valid);
  dom.settingTheme.querySelectorAll('input[name="settingThemeRadio"]').forEach((input) => {
    input.checked = input.value === valid;
  });
}

function getThemeSliderValue() {
  const checked = dom.settingTheme?.querySelector('input[name="settingThemeRadio"]:checked');
  return checked?.value || state.settings.theme || 'auto';
}

function applyTheme(theme) {
  const valid = ['auto', 'light', 'dark'].includes(theme) ? theme : 'auto';
  document.documentElement.setAttribute('data-theme', valid);
  syncThemeSliderUI(valid);
}

function updateChromeUI() {
  const { canEdit, publicReadOnly } = getEditorAccess();
  const syncConfigured = isGitHubSyncConfigured(state.settings);
  const hasRepoConfigured = Boolean(state.settings?.githubOwnerRepo?.includes('/'));
  const unsyncedCount = getUnsyncedChangesCount(state.overlay);

  dom.openAddModalBtn.classList.toggle('hidden', !canEdit);
  dom.headerPullBtn.classList.toggle('hidden', !hasRepoConfigured);
  dom.headerSyncBtn.classList.toggle('hidden', !(canEdit && syncConfigured));

  if (dom.headerSyncLabel) {
    dom.headerSyncLabel.textContent = unsyncedCount > 0 ? `Sync (${unsyncedCount})` : 'Synced';
  }
  const syncDot = dom.headerSyncBtn.querySelector('.sync-dot');
  if (syncDot) {
    syncDot.classList.toggle('pending', unsyncedCount > 0);
  }

  if (dom.footerStatusText) {
    if (!canEdit) {
      dom.footerStatusText.innerHTML = 'Public Reader Mode · Recipes loaded from <code>./recipes.json</code>.';
    } else if (syncConfigured) {
      dom.footerStatusText.innerHTML =
        unsyncedCount > 0
          ? `Owner Mode · <strong>${unsyncedCount}</strong> unsynced local change${unsyncedCount === 1 ? '' : 's'} on this device.`
          : 'Owner Mode · In sync with GitHub repository.';
    } else {
      dom.footerStatusText.innerHTML =
        unsyncedCount > 0
          ? `Owner Mode · <strong>${unsyncedCount}</strong> local-only change${unsyncedCount === 1 ? '' : 's'} (configure GitHub Sync in Settings to share across devices).`
          : 'Static GitHub Pages Recipe Book · Merged with <code>./recipes.json</code>.';
    }
  }

  if (dom.footerEditorToggleBtn) {
    if (canEdit) {
      dom.footerEditorToggleBtn.textContent = publicReadOnly ? 'Preview Reader Mode' : 'Reader Preview';
      dom.footerEditorToggleBtn.title = 'Preview how public visitors see the cookbook';
    } else {
      dom.footerEditorToggleBtn.textContent = 'Unlock Editing';
      dom.footerEditorToggleBtn.title = 'Switch to Owner Mode on this browser';
    }
  }
}

// Accessible Modal Helpers
function getFocusableElements(container) {
  return Array.from(
    container.querySelectorAll(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

function openModal(modalId) {
  const backdropMap = {
    recipeModal: dom.recipeModalBackdrop,
    settingsModal: dom.settingsModalBackdrop,
    confirmModal: dom.confirmModalBackdrop,
  };
  const modalMap = {
    recipeModal: dom.recipeModal,
    settingsModal: dom.settingsModal,
    confirmModal: dom.confirmModal,
  };
  const backdrop = backdropMap[modalId];
  const modal = modalMap[modalId];
  if (!backdrop || !modal) return;

  state.lastFocusedElement = document.activeElement;
  state.activeModalId = modalId;
  backdrop.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  const focusables = getFocusableElements(modal);
  if (focusables.length) {
    focusables[0].focus();
  }
}

function closeModal(modalId) {
  const backdropMap = {
    recipeModal: dom.recipeModalBackdrop,
    settingsModal: dom.settingsModalBackdrop,
    confirmModal: dom.confirmModalBackdrop,
  };
  const backdrop = backdropMap[modalId];
  if (!backdrop) return;
  backdrop.classList.add('hidden');
  if (modalId === 'confirmModal' && !dom.settingsModalBackdrop.classList.contains('hidden')) {
    state.activeModalId = 'settingsModal';
    return;
  }
  state.activeModalId = null;
  document.body.style.overflow = '';
  if (state.lastFocusedElement && typeof state.lastFocusedElement.focus === 'function') {
    state.lastFocusedElement.focus();
  }
}

function openConfirmDialog({ title, description, confirmLabel = 'Delete', onConfirm }) {
  dom.confirmModalTitle.textContent = title;
  dom.confirmModalDesc.textContent = description;
  dom.confirmProceedBtn.textContent = confirmLabel;

  const cleanup = () => {
    dom.confirmProceedBtn.removeEventListener('click', handleConfirm);
    dom.confirmCancelBtn.removeEventListener('click', handleCancel);
  };
  const handleConfirm = () => {
    cleanup();
    closeModal('confirmModal');
    onConfirm();
  };
  const handleCancel = () => {
    cleanup();
    closeModal('confirmModal');
  };

  dom.confirmProceedBtn.addEventListener('click', handleConfirm);
  dom.confirmCancelBtn.addEventListener('click', handleCancel);
  openModal('confirmModal');
}

// Routing
function getRecipeIdFromHash() {
  const hash = window.location.hash || '#/';
  const match = hash.match(/^#\/recipe\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function navigateToHome() {
  if (window.location.hash !== '#/' && window.location.hash !== '') {
    window.location.hash = '#/';
  } else {
    handleRouteChange();
  }
}

function navigateToRecipe(id) {
  const target = `#/recipe/${encodeURIComponent(id)}`;
  if (window.location.hash === target) {
    handleRouteChange();
  } else {
    window.location.hash = target;
  }
}

async function handleRouteChange() {
  const recipeId = getRecipeIdFromHash();
  if (recipeId) {
    const recipe = state.recipes.find((r) => r.id === recipeId);
    if (!recipe) {
      showToast('Recipe not found.');
      navigateToHome();
      return;
    }
    state.currentRecipeId = recipeId;
    if (state.cookingSession.recipeId !== recipeId) {
      state.cookingSession = {
        recipeId,
        targetServings: recipe.servings || 4,
        unitMode: 'original',
        checkedIngredients: new Set(),
        activeStep: null,
      };
    }
    renderCookingView(recipe);
    await wakeLock.enable();
    window.scrollTo({ top: 0, behavior: 'instant' });
  } else {
    state.currentRecipeId = null;
    await wakeLock.disable();
    renderShowcaseView();
  }
}

// Filtering & Search
function getAllTags() {
  const tagSet = new Set();
  state.recipes.forEach((r) => {
    (r.tags || []).forEach((t) => tagSet.add(t));
  });
  return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
}

function isQuickMeal(recipe) {
  const total = (recipe.prepTime || 0) + (recipe.cookTime || 0);
  const hasTag = (recipe.tags || []).some((t) => /quick/i.test(t));
  return hasTag || (total > 0 && total <= 30);
}

function filterRecipes() {
  const rawQuery = state.searchQuery.trim().toLowerCase();

  const list = state.recipes.filter((recipe) => {
    if (state.activeFilter === 'Favorites' && !recipe.favorite) return false;
    if (state.activeFilter === 'Quick Meals' && !isQuickMeal(recipe)) return false;
    if (
      state.activeFilter !== 'All' &&
      state.activeFilter !== 'Favorites' &&
      state.activeFilter !== 'Quick Meals'
    ) {
      const hasExactTag = (recipe.tags || []).some(
        (t) => t.toLowerCase() === state.activeFilter.toLowerCase()
      );
      if (!hasExactTag) return false;
    }

    if (!rawQuery) return true;

    const terms = rawQuery.split(/\s+/).filter(Boolean);
    const haystack = [
      recipe.title,
      recipe.summary,
      ...(recipe.tags || []),
      ...(recipe.ingredients || []),
      ...(recipe.instructions || []),
    ]
      .join(' ')
      .toLowerCase();

    return terms.every((term) => haystack.includes(term));
  });

  return list;
}

// Rendering: Showcase View
function getTagsToggleLabel(showTags) {
  if (showTags) return 'Hide Tags';
  return state.activeFilter !== 'All' ? `Tags (${state.activeFilter})` : 'Show Tags';
}

function buildShowcaseChipsHtml(favCount, allTags, hasActiveFilters) {
  return [
    `<button type="button" class="chip ${state.activeFilter === 'All' ? 'active' : ''}" data-filter="All">All (${state.recipes.length})</button>`,
    `<button type="button" class="chip ${state.activeFilter === 'Favorites' ? 'active' : ''}" data-filter="Favorites">♥ Favorites (${favCount})</button>`,
    `<button type="button" class="chip ${state.activeFilter === 'Quick Meals' ? 'active' : ''}" data-filter="Quick Meals">⚡ Quick Meals</button>`,
    ...allTags.map(
      (tag) =>
        `<button type="button" class="chip ${
          state.activeFilter === tag ? 'active' : ''
        }" data-filter="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`
    ),
    hasActiveFilters
      ? `<button type="button" class="chip chip-reset" id="resetFiltersBtn">Reset Filters</button>`
      : '',
  ].join('');
}

function updateShowcaseResultsOnly() {
  const recipes = filterRecipes();
  const favCount = state.recipes.filter((r) => r.favorite).length;
  const allTags = getAllTags().filter((t) => t.toLowerCase() !== 'quick meals');
  const hasActiveFilters = Boolean(state.searchQuery.trim()) || state.activeFilter !== 'All';
  const showTags = state.settings.showTags !== false;

  const chipBar = document.getElementById('chipBar');
  const resultsEl = document.getElementById('showcaseResults');
  const clearBtn = document.getElementById('clearSearchBtn');
  const tagsBtn = document.getElementById('toggleTagsBtn');

  if (!chipBar || !resultsEl) {
    renderShowcaseView();
    return;
  }

  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !state.searchQuery);
  }
  if (tagsBtn) {
    tagsBtn.setAttribute('aria-expanded', showTags ? 'true' : 'false');
    tagsBtn.textContent = getTagsToggleLabel(showTags);
  }

  chipBar.classList.toggle('hidden', !showTags);
  chipBar.innerHTML = buildShowcaseChipsHtml(favCount, allTags, hasActiveFilters);

  const cardsHtml = recipes.length
    ? `<div class="recipe-grid">${recipes.map((recipe) => renderRecipeCard(recipe)).join('')}</div>`
    : `<div class="empty-state">
        <h2>No matching recipes found</h2>
        <p>Try adjusting your search terms, clearing filters, or adding a new recipe.</p>
        <button type="button" class="btn btn-secondary" id="emptyResetBtn">Show All Recipes</button>
      </div>`;

  resultsEl.innerHTML = `
    <div class="results-meta">
      <span>Showing <strong>${recipes.length}</strong> of ${state.recipes.length} recipes</span>
    </div>
    ${cardsHtml}
  `;

  const bannerContainer = document.getElementById('syncBannerContainer');
  if (bannerContainer) {
    bannerContainer.innerHTML = buildSyncBannerHtml();
  }

  wireDynamicShowcaseButtons();
}

function buildSyncBannerHtml() {
  const { canEdit } = getEditorAccess();
  const unsyncedCount = getUnsyncedChangesCount(state.overlay);
  if (!canEdit || unsyncedCount === 0) return '';

  const syncConfigured = isGitHubSyncConfigured(state.settings);
  const noun = unsyncedCount === 1 ? 'change' : 'changes';

  if (syncConfigured) {
    return `
      <div class="sync-banner" role="status">
        <span><strong>${unsyncedCount} unsynced local ${noun}</strong> on this device — sync so your tablet and other devices get them.</span>
        <div class="sync-banner-actions">
          <button type="button" class="btn btn-primary btn-sm" id="bannerSyncNowBtn">Sync to GitHub</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="sync-banner" role="status">
      <span><strong>${unsyncedCount} local-only ${noun}</strong> saved in this browser only. Configure GitHub Sync or export <code>recipes.json</code> to share with your tablet.</span>
      <div class="sync-banner-actions">
        <button type="button" class="btn btn-secondary btn-sm" id="bannerSetupSyncBtn">Setup Sync / Export</button>
      </div>
    </div>
  `;
}

function renderShowcaseView() {
  const recipes = filterRecipes();
  const favCount = state.recipes.filter((r) => r.favorite).length;
  const allTags = getAllTags().filter((t) => t.toLowerCase() !== 'quick meals');
  const hasActiveFilters = Boolean(state.searchQuery.trim()) || state.activeFilter !== 'All';
  const showTags = state.settings.showTags !== false;

  const chipsHtml = buildShowcaseChipsHtml(favCount, allTags, hasActiveFilters);

  const cardsHtml = recipes.length
    ? `<div class="recipe-grid">${recipes.map((recipe) => renderRecipeCard(recipe)).join('')}</div>`
    : `<div class="empty-state">
        <h2>No matching recipes found</h2>
        <p>Try adjusting your search terms, clearing filters, or adding a new recipe.</p>
        <button type="button" class="btn btn-secondary" id="emptyResetBtn">Show All Recipes</button>
      </div>`;

  dom.mainContent.innerHTML = `
    <div class="container">
      <div id="syncBannerContainer">${buildSyncBannerHtml()}</div>
      <section class="discovery-panel" aria-label="Search and filter recipes">
        <div class="discovery-top">
          <div class="search-box">
            <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="11" cy="11" r="8"></circle>
              <path d="m21 21-4.3-4.3"></path>
            </svg>
            <input
              type="search"
              id="searchInput"
              class="search-input"
              value="${escapeHtml(state.searchQuery)}"
              placeholder="Search recipes by title, ingredient, tag, or step..."
              aria-label="Search recipes"
            >
            <button type="button" class="search-clear ${state.searchQuery ? '' : 'hidden'}" id="clearSearchBtn" aria-label="Clear search">✕</button>
          </div>
          <button
            type="button"
            class="tags-toggle"
            id="toggleTagsBtn"
            aria-expanded="${showTags ? 'true' : 'false'}"
            aria-controls="chipBar"
          >
            ${escapeHtml(getTagsToggleLabel(showTags))}
          </button>
        </div>
        <div class="chip-bar ${showTags ? '' : 'hidden'}" id="chipBar" role="group" aria-label="Quick category filters">
          ${chipsHtml}
        </div>
      </section>

      <div id="showcaseResults">
        <div class="results-meta">
          <span>Showing <strong>${recipes.length}</strong> of ${state.recipes.length} recipes</span>
        </div>
        ${cardsHtml}
      </div>
    </div>
  `;

  wireShowcaseEvents();
  wireDynamicShowcaseButtons();
}

function renderRecipeCard(recipe) {
  const imgSrc = resolveDisplayImageSrc(recipe.image) || PLACEHOLDER_IMAGE;
  const totalTime = formatTotalTime(recipe.prepTime, recipe.cookTime);
  const { canEdit } = getEditorAccess();
  const isLocalOnly = canEdit && isRecipeUnsynced(recipe.id, state.overlay);
  const showTags = state.settings.showTags !== false;
  const tagsHtml = showTags
    ? (recipe.tags || [])
        .slice(0, 3)
        .map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`)
        .join('')
    : '';
  const hasFooterTags = isLocalOnly || Boolean(tagsHtml);

  return `
    <article class="recipe-card">
      <div class="card-media">
        <img
          src="${escapeHtml(imgSrc)}"
          alt="${escapeHtml(recipe.title)}"
          class="card-image"
          loading="lazy"
          referrerpolicy="no-referrer"
          onerror="this.onerror=null;this.src='${PLACEHOLDER_IMAGE}';"
        >
        <button
          type="button"
          class="card-fav-btn"
          data-fav-id="${escapeHtml(recipe.id)}"
          aria-pressed="${recipe.favorite ? 'true' : 'false'}"
          aria-label="${recipe.favorite ? 'Remove from favorites' : 'Add to favorites'}"
          title="${recipe.favorite ? 'Unfavorite' : 'Favorite'}"
        >${recipe.favorite ? '♥' : '♡'}</button>
      </div>
      <div class="card-body">
        <a href="#/recipe/${encodeURIComponent(recipe.id)}" class="card-title-link">${escapeHtml(recipe.title)}</a>
        <p class="card-summary">${escapeHtml(recipe.summary || 'Tap to open distraction-free cooking view.')}</p>
        <div class="card-meta">
          <span>⏱ ${escapeHtml(totalTime)}</span>
          <span>🍽 ${recipe.servings} servings</span>
        </div>
        ${
          hasFooterTags
            ? `<div class="card-tags">
                ${
                  isLocalOnly
                    ? `<span class="tag-pill local-pill" title="Saved locally in this browser, not yet synced to recipes.json">Local only</span>`
                    : ''
                }
                ${tagsHtml}
              </div>`
            : ''
        }
      </div>
    </article>
  `;
}

function wireDynamicShowcaseButtons() {
  document.getElementById('bannerSyncNowBtn')?.addEventListener('click', () => handleGitHubSync(false));
  document.getElementById('bannerSetupSyncBtn')?.addEventListener('click', openSettingsModal);
  document.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeFilter = btn.getAttribute('data-filter') || 'All';
      updateShowcaseResultsOnly();
    });
  });

  const resetBtn = document.getElementById('resetFiltersBtn') || document.getElementById('emptyResetBtn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      state.searchQuery = '';
      state.activeFilter = 'All';
      const searchInput = document.getElementById('searchInput');
      if (searchInput) searchInput.value = '';
      updateShowcaseResultsOnly();
    });
  }

  document.querySelectorAll('[data-fav-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.getAttribute('data-fav-id');
      toggleFavorite(id);
      updateShowcaseResultsOnly();
    });
  });
}

function wireShowcaseEvents() {
  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      updateShowcaseResultsOnly();
    });
  }

  const clearBtn = document.getElementById('clearSearchBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      state.searchQuery = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      updateShowcaseResultsOnly();
    });
  }

  const tagsBtn = document.getElementById('toggleTagsBtn');
  if (tagsBtn) {
    tagsBtn.addEventListener('click', () => {
      const nextShow = !(state.settings.showTags !== false);
      state.settings = saveSettings({ ...state.settings, showTags: nextShow });
      updateShowcaseResultsOnly();
    });
  }
}

// Rendering: Cooking View
function updateWakeLockButtonUI() {
  const btn = document.getElementById('wakeLockToggleBtn');
  if (!btn) return;
  const { supported, active, wanted } = state.wakeLockStatus;
  btn.setAttribute('aria-checked', wanted ? 'true' : 'false');
  const textEl = btn.querySelector('.wakelock-label');
  if (textEl) {
    if (!supported) {
      textEl.textContent = wanted ? 'Screen Awake (Unsupported)' : 'Keep Screen Awake';
    } else if (wanted && active) {
      textEl.textContent = 'Screen Awake: On';
    } else if (wanted) {
      textEl.textContent = 'Screen Awake: Pending';
    } else {
      textEl.textContent = 'Screen Awake: Off';
    }
  }
}

function renderCookingView(recipe) {
  const session = state.cookingSession;
  const baseServings = recipe.servings || 4;
  const scaleFactor = session.targetServings / baseServings;
  const imgSrc = resolveDisplayImageSrc(recipe.image);

  const multipliers = [0.5, 1, 2, 3];
  const multiplierButtons = multipliers
    .map((m) => {
      const target = Math.max(0.5, Math.round(baseServings * m * 10) / 10);
      const isActive = Math.abs(session.targetServings - target) < 0.05;
      return `<button type="button" class="seg-btn ${isActive ? 'active' : ''}" data-scale-mult="${m}">${m}×</button>`;
    })
    .join('');

  const ingredientsHtml = (recipe.ingredients || [])
    .map((line, idx) => {
      const formatted = formatIngredientLine(line, scaleFactor, session.unitMode);
      const checked = session.checkedIngredients.has(idx);
      const qtyHtml = formatted.quantityText
        ? `<span class="ingredient-qty">${escapeHtml(formatted.quantityText)}</span> `
        : '';
      return `
        <li class="ingredient-item ${checked ? 'checked' : ''}" data-ing-item="${idx}">
          <label class="ingredient-label">
            <input type="checkbox" class="ingredient-checkbox" data-ing-check="${idx}" ${checked ? 'checked' : ''}>
            <span class="ingredient-text">${qtyHtml}${escapeHtml(formatted.nameText)}</span>
          </label>
        </li>
      `;
    })
    .join('');

  const stepsHtml = (recipe.instructions || [])
    .map((step, idx) => {
      const isActive = session.activeStep === idx;
      return `
        <li>
          <button
            type="button"
            class="step-card ${isActive ? 'active' : ''}"
            data-step-idx="${idx}"
            aria-pressed="${isActive ? 'true' : 'false'}"
          >
            <span class="step-number">${idx + 1}</span>
            <span>${escapeHtml(step)}</span>
          </button>
        </li>
      `;
    })
    .join('');

  const safeSource = sanitizeUrl(recipe.sourceUrl);
  const { canEdit } = getEditorAccess();
  const isLocalOnly = canEdit && isRecipeUnsynced(recipe.id, state.overlay);
  const showTags = state.settings.showTags !== false;
  const visibleTags = showTags ? recipe.tags || [] : [];

  dom.mainContent.innerHTML = `
    <div class="container cooking-view">
      <div class="cooking-topbar">
        <button type="button" class="btn btn-secondary" id="backToRecipesBtn">← All Recipes</button>
        <div class="cooking-topbar-actions">
          <button type="button" class="wakelock-switch" id="wakeLockToggleBtn" role="switch" aria-checked="true" title="Prevent screen from sleeping while cooking">
            <span class="wakelock-label">Screen Awake: On</span>
            <span class="toggle-track" aria-hidden="true">
              <span class="toggle-thumb"></span>
            </span>
          </button>
          <button type="button" class="btn btn-secondary" id="detailFavBtn" aria-pressed="${recipe.favorite ? 'true' : 'false'}">
            ${recipe.favorite ? '♥ Favorited' : '♡ Favorite'}
          </button>
          ${
            canEdit
              ? `<button type="button" class="btn btn-secondary" id="detailEditBtn">Edit</button>
                 <button type="button" class="btn btn-ghost" id="detailDeleteBtn">Delete</button>`
              : ''
          }
        </div>
      </div>

      <section class="cooking-hero ${imgSrc ? '' : 'no-image'}">
        <div>
          <h1 class="cooking-title">${escapeHtml(recipe.title)}</h1>
          ${recipe.summary ? `<p class="cooking-summary">${escapeHtml(recipe.summary)}</p>` : ''}
          <div class="cooking-stats">
            <div class="stat-box"><span class="stat-label">Prep</span><span class="stat-val">${escapeHtml(formatDuration(recipe.prepTime))}</span></div>
            <div class="stat-box"><span class="stat-label">Cook</span><span class="stat-val">${escapeHtml(formatDuration(recipe.cookTime))}</span></div>
            <div class="stat-box"><span class="stat-label">Total</span><span class="stat-val">${escapeHtml(formatTotalTime(recipe.prepTime, recipe.cookTime))}</span></div>
            <div class="stat-box"><span class="stat-label">Base Yield</span><span class="stat-val">${baseServings} servings</span></div>
          </div>
          ${
            visibleTags.length || isLocalOnly
              ? `<div class="card-tags">
                  ${isLocalOnly ? `<span class="tag-pill local-pill">Local only</span>` : ''}
                  ${visibleTags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}
                </div>`
              : ''
          }
          ${
            safeSource
              ? `<p class="cooking-source">Source: <a href="${escapeHtml(safeSource)}" target="_blank" rel="noopener noreferrer">${escapeHtml(safeSource)}</a></p>`
              : ''
          }
        </div>
        ${
          imgSrc
            ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(recipe.title)}" class="cooking-hero-image" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${PLACEHOLDER_IMAGE}';">`
            : ''
        }
      </section>

      <section class="cooking-controls" aria-label="Scaling and units">
        <div class="control-group">
          <span class="control-label">Servings:</span>
          <div class="segmented" role="group" aria-label="Quick scale multipliers">
            ${multiplierButtons}
          </div>
          <div class="servings-stepper">
            <button type="button" class="btn btn-secondary btn-sm" id="servingsDecBtn" aria-label="Decrease servings">−</button>
            <input type="number" id="servingsCustomInput" class="servings-input" min="0.5" max="100" step="0.5" value="${session.targetServings}" aria-label="Custom servings">
            <button type="button" class="btn btn-secondary btn-sm" id="servingsIncBtn" aria-label="Increase servings">+</button>
          </div>
        </div>

        <div class="control-group">
          <span class="control-label">Units:</span>
          <div class="segmented" role="group" aria-label="Unit system">
            <button type="button" class="seg-btn ${session.unitMode === 'original' ? 'active' : ''}" data-unit-mode="original">Original</button>
            <button type="button" class="seg-btn ${session.unitMode === 'metric' ? 'active' : ''}" data-unit-mode="metric">Metric (g, ml, dl)</button>
          </div>
        </div>
      </section>

      <div class="cooking-columns">
        <section class="panel" aria-label="Ingredients">
          <div class="panel-header">
            <h2>Ingredients</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="clearIngChecksBtn">Clear checks</button>
          </div>
          <ul class="ingredient-list">
            ${ingredientsHtml || '<li class="field-help">No ingredients listed.</li>'}
          </ul>
        </section>

        <section class="panel" aria-label="Instructions">
          <div class="panel-header">
            <h2>Instructions</h2>
            <span class="field-help">Tap any step to highlight</span>
          </div>
          <ol class="step-list">
            ${stepsHtml || '<li class="field-help">No instructions listed.</li>'}
          </ol>
        </section>
      </div>

      <section class="panel notes-panel" aria-label="Personal notes">
        <div class="panel-header">
          <h2>Personal Notes</h2>
          <span id="notesSavedStatus" class="notes-status"></span>
        </div>
        <textarea
          id="cookingNotesTextarea"
          class="textarea"
          rows="3"
          placeholder="Add personal seasoning tweaks, oven notes, or pairing ideas..."
          aria-label="Personal notes"
        >${escapeHtml(recipe.notes || '')}</textarea>
      </section>
    </div>
  `;

  updateWakeLockButtonUI();
  wireCookingViewEvents(recipe);
}

function wireCookingViewEvents(recipe) {
  document.getElementById('backToRecipesBtn')?.addEventListener('click', navigateToHome);

  document.getElementById('wakeLockToggleBtn')?.addEventListener('click', async () => {
    if (wakeLock.wanted) {
      await wakeLock.disable();
    } else {
      await wakeLock.enable();
    }
  });

  document.getElementById('detailFavBtn')?.addEventListener('click', () => {
    toggleFavorite(recipe.id);
    const updated = state.recipes.find((r) => r.id === recipe.id);
    if (updated) renderCookingView(updated);
  });

  document.getElementById('detailEditBtn')?.addEventListener('click', () => {
    openRecipeModalForEdit(recipe);
  });

  document.getElementById('detailDeleteBtn')?.addEventListener('click', () => {
    openConfirmDialog({
      title: 'Delete Recipe?',
      description: `Are you sure you want to delete "${recipe.title}"? This removes it from your cookbook.`,
      confirmLabel: 'Delete Recipe',
      onConfirm: () => {
        deleteRecipeById(recipe.id);
        showToast(`Deleted "${recipe.title}".`);
        navigateToHome();
      },
    });
  });

  // Scaling
  document.querySelectorAll('[data-scale-mult]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mult = Number(btn.getAttribute('data-scale-mult'));
      const base = recipe.servings || 4;
      state.cookingSession.targetServings = Math.max(0.5, Math.round(base * mult * 10) / 10);
      renderCookingView(recipe);
    });
  });

  document.getElementById('servingsDecBtn')?.addEventListener('click', () => {
    state.cookingSession.targetServings = Math.max(1, Math.round((state.cookingSession.targetServings - 1) * 10) / 10);
    renderCookingView(recipe);
  });

  document.getElementById('servingsIncBtn')?.addEventListener('click', () => {
    state.cookingSession.targetServings = Math.min(100, Math.round((state.cookingSession.targetServings + 1) * 10) / 10);
    renderCookingView(recipe);
  });

  document.getElementById('servingsCustomInput')?.addEventListener('change', (e) => {
    const val = Number(e.target.value);
    if (Number.isFinite(val) && val > 0) {
      state.cookingSession.targetServings = Math.min(100, Math.max(0.5, val));
    }
    renderCookingView(recipe);
  });

  // Unit toggle
  document.querySelectorAll('[data-unit-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cookingSession.unitMode = btn.getAttribute('data-unit-mode') || 'original';
      renderCookingView(recipe);
    });
  });

  // Ingredient checkboxes (in-place toggle to preserve smooth scroll)
  document.querySelectorAll('[data-ing-check]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const idx = Number(checkbox.getAttribute('data-ing-check'));
      const li = document.querySelector(`[data-ing-item="${idx}"]`);
      if (checkbox.checked) {
        state.cookingSession.checkedIngredients.add(idx);
        li?.classList.add('checked');
      } else {
        state.cookingSession.checkedIngredients.delete(idx);
        li?.classList.remove('checked');
      }
    });
  });

  document.getElementById('clearIngChecksBtn')?.addEventListener('click', () => {
    state.cookingSession.checkedIngredients.clear();
    document.querySelectorAll('[data-ing-check]').forEach((cb) => {
      cb.checked = false;
    });
    document.querySelectorAll('[data-ing-item]').forEach((li) => {
      li.classList.remove('checked');
    });
  });

  // Instruction step highlight
  document.querySelectorAll('[data-step-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-step-idx'));
      const nextActive = state.cookingSession.activeStep === idx ? null : idx;
      state.cookingSession.activeStep = nextActive;
      document.querySelectorAll('[data-step-idx]').forEach((el) => {
        const elIdx = Number(el.getAttribute('data-step-idx'));
        const active = elIdx === nextActive;
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
  });

  // Auto-save personal notes
  let notesTimer = null;
  const notesTextarea = document.getElementById('cookingNotesTextarea');
  const notesStatus = document.getElementById('notesSavedStatus');
  if (notesTextarea) {
    notesTextarea.addEventListener('input', () => {
      if (notesStatus) notesStatus.textContent = 'Saving...';
      clearTimeout(notesTimer);
      notesTimer = setTimeout(() => {
        saveRecipeNotes(recipe.id, notesTextarea.value);
        if (notesStatus) notesStatus.textContent = 'Saved locally';
      }, 280);
    });
  }
}

// Data Mutations
function markDirtyId(id) {
  if (!state.overlay.dirtyIds) state.overlay.dirtyIds = [];
  if (!state.overlay.dirtyIds.includes(id)) {
    state.overlay.dirtyIds.push(id);
  }
}

function toggleFavorite(id) {
  const recipe = state.recipes.find((r) => r.id === id);
  if (!recipe) return;
  const nextFav = !recipe.favorite;
  const now = new Date().toISOString();
  state.overlay.favorites[id] = nextFav;
  state.overlay.overrides[id] = normalizeRecipe({ ...recipe, favorite: nextFav, updatedAt: now });
  if (getEditorAccess().canEdit) {
    markDirtyId(id);
  }
  saveLocalOverlay(state.overlay);
  rebuildRecipes();
  updateChromeUI();
}

function saveRecipeNotes(id, notesText) {
  const recipe = state.recipes.find((r) => r.id === id);
  const now = new Date().toISOString();
  state.overlay.notes[id] = notesText;
  if (recipe) {
    state.overlay.overrides[id] = normalizeRecipe({ ...recipe, notes: notesText, updatedAt: now });
  }
  if (getEditorAccess().canEdit) {
    markDirtyId(id);
  }
  saveLocalOverlay(state.overlay);
  rebuildRecipes();
  updateChromeUI();
}

function upsertRecipe(recipeInput) {
  const normalized = normalizeRecipe({
    ...recipeInput,
    updatedAt: new Date().toISOString(),
  });
  state.overlay.deletedIds = (state.overlay.deletedIds || []).filter((d) => d !== normalized.id);
  state.overlay.overrides[normalized.id] = normalized;
  state.overlay.favorites[normalized.id] = normalized.favorite;
  state.overlay.notes[normalized.id] = normalized.notes;
  markDirtyId(normalized.id);
  saveLocalOverlay(state.overlay);
  rebuildRecipes();
  updateChromeUI();
  return normalized;
}

function deleteRecipeById(id) {
  const existsInRemote = state.remoteCatalog.recipes.some((r) => r.id === id);
  delete state.overlay.overrides[id];
  delete state.overlay.favorites[id];
  delete state.overlay.notes[id];
  state.overlay.dirtyIds = (state.overlay.dirtyIds || []).filter((d) => d !== id);
  if (existsInRemote && !state.overlay.deletedIds.includes(id)) {
    state.overlay.deletedIds.push(id);
  }
  saveLocalOverlay(state.overlay);
  rebuildRecipes();
  updateChromeUI();
}

// Add / Import / Edit Modal Logic
function switchImportTab(tabName) {
  document.querySelectorAll('[data-import-tab]').forEach((btn) => {
    const active = btn.getAttribute('data-import-tab') === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.getElementById('tabPanelUrl')?.classList.toggle('hidden', tabName !== 'url');
  document.getElementById('tabPanelFile')?.classList.toggle('hidden', tabName !== 'file');
  document.getElementById('tabPanelText')?.classList.toggle('hidden', tabName !== 'text');
  document.getElementById('tabPanelScratch')?.classList.toggle('hidden', tabName !== 'scratch');
}

function populateRecipeForm(recipe, isEdit = false) {
  dom.formRecipeId.value = isEdit ? recipe.id : '';
  dom.formTitle.value = recipe.title || '';
  dom.formSummary.value = recipe.summary || '';
  dom.formPrepTime.value = recipe.prepTime ? String(recipe.prepTime) : '';
  dom.formCookTime.value = recipe.cookTime ? String(recipe.cookTime) : '';
  dom.formServings.value = String(recipe.servings || 4);
  dom.formTags.value = (recipe.tags || []).join(', ');
  dom.formImage.value = recipe.image || '';
  dom.formIngredients.value = (recipe.ingredients || []).join('\n');
  dom.formInstructions.value = (recipe.instructions || []).join('\n');
  dom.formSourceUrl.value = recipe.sourceUrl || '';
  dom.formNotes.value = recipe.notes || '';
  updateImageFieldUI();
}

function setImageNotice(text, variant = 'warning', showExtractBtn = false) {
  if (!text) {
    dom.formImageNotice.classList.add('hidden');
    dom.formImageNotice.className = 'alert hidden';
    dom.formImageNoticeText.textContent = '';
    dom.resolveGooglePhotosBtn.classList.add('hidden');
    return;
  }
  dom.formImageNotice.className = `alert alert-${variant}`;
  dom.formImageNoticeText.textContent = text;
  dom.resolveGooglePhotosBtn.classList.toggle('hidden', !showExtractBtn);
}

let imagePreviewDebounce = null;
let latestImagePreviewValue = '';

function updateImageFieldUI({ immediate = false } = {}) {
  const raw = dom.formImage.value.trim();
  latestImagePreviewValue = raw;
  clearTimeout(imagePreviewDebounce);

  if (!raw) {
    setImageNotice('');
    dom.formImagePreviewWrap.classList.add('hidden');
    dom.formImagePreview.removeAttribute('src');
    return;
  }

  const kind = classifyImageUrl(raw);
  if (kind === 'google-private') {
    setImageNotice(
      'This Google Photos address is a private page link, not an image file. Upload the photo directly (Upload Photo) or create a public share link instead.',
      'warning',
      false
    );
    dom.formImagePreviewWrap.classList.add('hidden');
    dom.formImagePreview.removeAttribute('src');
    return;
  }

  if (kind === 'google-share') {
    setImageNotice(
      'Google Photos share links point to a webpage, not the image itself. Click "Extract Image URL" to grab the direct image link, or use Upload Photo for a permanent copy.',
      'warning',
      true
    );
    dom.formImagePreviewWrap.classList.add('hidden');
    dom.formImagePreview.removeAttribute('src');
    return;
  }

  const safe = sanitizeUrl(raw);
  if (!safe) {
    setImageNotice('Please enter a valid http://, https://, or relative image path.', 'warning', false);
    dom.formImagePreviewWrap.classList.add('hidden');
    dom.formImagePreview.removeAttribute('src');
    return;
  }

  if (kind === 'google-direct') {
    setImageNotice(
      'Direct Google Photos links can eventually expire or break. Use Upload Photo if you want a permanent copy stored with your recipe.',
      'warning',
      false
    );
  } else if (!raw.startsWith('data:image/')) {
    setImageNotice('');
  }

  const loadPreview = () => {
    if (latestImagePreviewValue !== raw) return;
    const displaySrc = resolveDisplayImageSrc(safe);
    dom.formImagePreview.src = displaySrc;
    dom.formImagePreviewWrap.classList.remove('hidden');
  };

  if (immediate) {
    loadPreview();
  } else {
    imagePreviewDebounce = setTimeout(loadPreview, 250);
  }
}

async function handleResolveGooglePhotosClick() {
  const raw = dom.formImage.value.trim();
  if (!raw) return;

  dom.resolveGooglePhotosBtn.disabled = true;
  dom.resolveGooglePhotosBtn.textContent = 'Extracting...';
  try {
    const directUrl = await resolveGooglePhotosImageUrl(raw, state.settings.corsProxy);
    dom.formImage.value = upgradeGoogleImageSize(directUrl, 1200);
    setImageNotice(
      'Extracted direct image URL from Google Photos. Note: Google links can expire later, so Upload Photo is more permanent.',
      'success',
      false
    );
    latestImagePreviewValue = dom.formImage.value.trim();
    dom.formImagePreview.src = latestImagePreviewValue;
    dom.formImagePreviewWrap.classList.remove('hidden');
  } catch (err) {
    setImageNotice(err.message, 'warning', true);
  } finally {
    dom.resolveGooglePhotosBtn.disabled = false;
    dom.resolveGooglePhotosBtn.textContent = 'Extract Image URL';
  }
}

function compressImageFile(file, maxWidth, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That file could not be decoded as an image.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

async function handleImageFileUpload(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    setImageNotice('Please select an image file (JPEG, PNG, WebP, etc.).', 'danger', false);
    return;
  }

  dom.formImageUploadLabel.classList.add('disabled');
  setImageNotice('Optimizing photo...', 'success', false);

  try {
    if (isGitHubSyncConfigured(state.settings)) {
      const dataUrl = await compressImageFile(file, 1200, 0.82);
      const baseName = (dom.formTitle.value.trim() || file.name.replace(/\.[^.]+$/, '') || 'recipe')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32) || 'recipe';
      const filename = `${baseName}-${Math.random().toString(36).slice(2, 7)}.jpg`;

      setImageNotice('Uploading photo to your GitHub repository...', 'success', false);
      const uploaded = await uploadImageToGitHub(dataUrl, filename, state.settings);
      uploadedImagePreviews.set(uploaded.path, dataUrl);
      dom.formImage.value = uploaded.path;
      latestImagePreviewValue = uploaded.path;
      dom.formImagePreview.src = dataUrl;
      dom.formImagePreviewWrap.classList.remove('hidden');
      setImageNotice(
        `Uploaded to GitHub as ${uploaded.path}. Save the recipe and Sync to GitHub so other devices see it too.`,
        'success',
        false
      );
    } else {
      const dataUrl = await compressImageFile(file, 850, 0.72);
      dom.formImage.value = dataUrl;
      latestImagePreviewValue = dataUrl;
      dom.formImagePreview.src = dataUrl;
      dom.formImagePreviewWrap.classList.remove('hidden');
      const approxKb = Math.round((dataUrl.length * 0.75) / 1024);
      setImageNotice(
        `Embedded photo (~${approxKb} KB). Tip: configure GitHub Sync in Settings to store photos cleanly inside your repository.`,
        'warning',
        false
      );
    }
  } catch (err) {
    setImageNotice(`Photo upload failed: ${err.message}`, 'danger', false);
  } finally {
    dom.formImageUploadLabel.classList.remove('disabled');
  }
}

function resetImportUI() {
  dom.importUrlInput.value = '';
  dom.pasteHtmlInput.value = '';
  dom.importPlainTextInput.value = '';
  if (dom.importRecipeFileInput) dom.importRecipeFileInput.value = '';
  dom.pasteHtmlFallbackDetails.open = false;
  dom.duplicateUrlWarning.classList.add('hidden');
  dom.urlImportStatus.classList.add('hidden');
  dom.fileImportStatus?.classList.add('hidden');
  dom.fileDuplicateUrlWarning?.classList.add('hidden');
  dom.recipeFileDropzone?.classList.remove('is-dragover');
  dom.parseSuccessBanner.classList.add('hidden');
  dom.formValidationError.classList.add('hidden');
  setImageNotice('');
  dom.formImagePreviewWrap.classList.add('hidden');
  dom.formImagePreview.removeAttribute('src');
}

function openRecipeModalForAdd() {
  resetImportUI();
  dom.recipeModalTitle.textContent = 'Add Recipe';
  dom.saveRecipeBtn.textContent = 'Save Recipe';
  dom.importSection.classList.remove('hidden');
  switchImportTab('url');
  populateRecipeForm({ servings: 4 }, false);
  openModal('recipeModal');
}

function openRecipeModalForEdit(recipe) {
  resetImportUI();
  dom.recipeModalTitle.textContent = 'Edit Recipe';
  dom.saveRecipeBtn.textContent = 'Update Recipe';
  dom.importSection.classList.add('hidden');
  populateRecipeForm(recipe, true);
  openModal('recipeModal');
}

function checkDuplicateUrl(rawUrl) {
  const norm = normalizeUrl(rawUrl);
  if (!norm) {
    dom.duplicateUrlWarning.classList.add('hidden');
    return null;
  }
  const existing = state.recipes.find((r) => r.sourceUrl && normalizeUrl(r.sourceUrl) === norm);
  if (existing) {
    dom.duplicateUrlText.textContent = `A recipe from this URL is already saved: "${existing.title}".`;
    dom.openDuplicateRecipeBtn.onclick = () => {
      closeModal('recipeModal');
      navigateToRecipe(existing.id);
    };
    dom.duplicateUrlWarning.classList.remove('hidden');
    return existing;
  }
  dom.duplicateUrlWarning.classList.add('hidden');
  return null;
}

function showParseBanner(parsed, sourceNote) {
  const ingCount = (parsed.ingredients || []).length;
  const stepCount = (parsed.instructions || []).length;
  dom.parseSuccessBanner.textContent = `Parsed via ${parsed.parserUsed}${sourceNote ? ` (${sourceNote})` : ''}: ${ingCount} ingredients, ${stepCount} steps. Review and edit below before saving.`;
  dom.parseSuccessBanner.classList.remove('hidden');
}

async function handleUrlFetchImport() {
  const url = dom.importUrlInput.value.trim();
  if (!url) {
    dom.urlImportStatus.className = 'alert alert-warning';
    dom.urlImportStatus.textContent = 'Please enter a recipe URL first.';
    dom.urlImportStatus.classList.remove('hidden');
    return;
  }

  checkDuplicateUrl(url);
  dom.fetchUrlBtn.disabled = true;
  dom.fetchUrlBtn.textContent = 'Fetching...';
  dom.urlImportStatus.className = 'alert';
  dom.urlImportStatus.textContent = 'Attempting direct fetch and CORS fallback if needed...';
  dom.urlImportStatus.classList.remove('hidden');

  try {
    const { recipe, transport } = await fetchAndParseRecipeUrl(url, state.settings.corsProxy);
    populateRecipeForm(recipe, false);
    dom.urlImportStatus.classList.add('hidden');
    showParseBanner(recipe, transport);
    dom.formTitle.focus();
  } catch (err) {
    dom.urlImportStatus.className = 'alert alert-warning';
    dom.urlImportStatus.textContent = err.message;
    dom.urlImportStatus.classList.remove('hidden');
    dom.pasteHtmlFallbackDetails.open = true;
  } finally {
    dom.fetchUrlBtn.disabled = false;
    dom.fetchUrlBtn.textContent = 'Fetch & Parse';
  }
}

function handlePastedHtmlOrTextImport() {
  const raw = dom.pasteHtmlInput.value.trim();
  if (!raw) return;
  const sourceUrl = dom.importUrlInput.value.trim();
  const looksLikeHtml = /<(?:script|html|body|div|p|li|h1|h2)\b/i.test(raw);
  const parsed = looksLikeHtml ? parseRecipeFromHtml(raw, sourceUrl) : { ...parseRecipeFromPlainText(raw), sourceUrl: sanitizeUrl(sourceUrl) };
  populateRecipeForm(parsed, false);
  showParseBanner(parsed, 'Pasted content');
  dom.formTitle.focus();
}

function handlePlainTextImport() {
  const raw = dom.importPlainTextInput.value.trim();
  if (!raw) return;
  const parsed = parseRecipeFromPlainText(raw);
  populateRecipeForm(parsed, false);
  showParseBanner(parsed, 'Plain text');
  dom.formTitle.focus();
}

function checkFileDuplicateUrl(rawUrl) {
  const norm = normalizeUrl(rawUrl);
  if (!norm || !dom.fileDuplicateUrlWarning) {
    dom.fileDuplicateUrlWarning?.classList.add('hidden');
    return null;
  }
  const existing = state.recipes.find((r) => r.sourceUrl && normalizeUrl(r.sourceUrl) === norm);
  if (existing) {
    dom.fileDuplicateUrlText.textContent = `A recipe from this URL is already saved: "${existing.title}".`;
    dom.openFileDuplicateRecipeBtn.onclick = () => {
      closeModal('recipeModal');
      navigateToRecipe(existing.id);
    };
    dom.fileDuplicateUrlWarning.classList.remove('hidden');
    return existing;
  }
  dom.fileDuplicateUrlWarning.classList.add('hidden');
  return null;
}

async function processUploadedRecipeFile(file) {
  if (!file) return;
  dom.fileImportStatus.classList.add('hidden');
  dom.fileDuplicateUrlWarning.classList.add('hidden');

  const lowerName = file.name.toLowerCase();
  const isSupported = /\.(md|markdown|txt|json|html|htm)$/i.test(lowerName) ||
    file.type.startsWith('text/') ||
    file.type === 'application/json';
  if (!isSupported) {
    dom.fileImportStatus.className = 'alert alert-danger';
    dom.fileImportStatus.textContent = `Unsupported file type ("${file.name}"). Upload a .md, .txt, or single-recipe .json file.`;
    dom.fileImportStatus.classList.remove('hidden');
    return;
  }

  try {
    const content = await file.text();
    const parsed = parseRecipeFromFile(file.name, content);
    populateRecipeForm(parsed, false);
    if (parsed.sourceUrl) {
      checkFileDuplicateUrl(parsed.sourceUrl);
    }
    dom.fileImportStatus.className = 'alert alert-success';
    dom.fileImportStatus.textContent = `Loaded "${file.name}". Review the fields below and click Save Recipe.`;
    dom.fileImportStatus.classList.remove('hidden');
    showParseBanner(parsed, file.name);
    dom.formTitle.focus();
  } catch (err) {
    dom.fileImportStatus.className = 'alert alert-warning';
    dom.fileImportStatus.textContent = err.message;
    dom.fileImportStatus.classList.remove('hidden');
  }
}

function handleRecipeFileInputChange(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) {
    processUploadedRecipeFile(file);
  }
}

function handleRecipeFormSubmit(e) {
  e.preventDefault();
  dom.formValidationError.classList.add('hidden');

  const title = dom.formTitle.value.trim();
  const servings = Number(dom.formServings.value);
  const ingredients = dom.formIngredients.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const instructions = dom.formInstructions.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!title) {
    dom.formValidationError.textContent = 'Please provide a recipe title.';
    dom.formValidationError.classList.remove('hidden');
    dom.formTitle.focus();
    return;
  }
  if (!Number.isFinite(servings) || servings < 1) {
    dom.formValidationError.textContent = 'Servings must be at least 1.';
    dom.formValidationError.classList.remove('hidden');
    dom.formServings.focus();
    return;
  }
  if (ingredients.length === 0) {
    dom.formValidationError.textContent = 'Please enter at least one ingredient.';
    dom.formValidationError.classList.remove('hidden');
    dom.formIngredients.focus();
    return;
  }
  if (instructions.length === 0) {
    dom.formValidationError.textContent = 'Please enter at least one instruction step.';
    dom.formValidationError.classList.remove('hidden');
    dom.formInstructions.focus();
    return;
  }

  const existingId = dom.formRecipeId.value.trim();
  const existing = existingId ? state.recipes.find((r) => r.id === existingId) : null;

  const saved = upsertRecipe({
    id: existingId || generateId(title),
    title,
    summary: dom.formSummary.value.trim(),
    image: dom.formImage.value.trim(),
    prepTime: Number(dom.formPrepTime.value) || 0,
    cookTime: Number(dom.formCookTime.value) || 0,
    servings,
    tags: dom.formTags.value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    ingredients,
    instructions,
    sourceUrl: dom.formSourceUrl.value.trim(),
    notes: dom.formNotes.value.trim(),
    favorite: existing ? existing.favorite : false,
    isStarter: existing ? existing.isStarter : false,
  });

  closeModal('recipeModal');
  if (existing && state.cookingSession.recipeId === saved.id && existing.servings !== saved.servings) {
    state.cookingSession.targetServings = saved.servings;
  }
  showToast(existing ? `Updated "${saved.title}".` : `Saved "${saved.title}".`);
  navigateToRecipe(saved.id);
}

// Settings, Backup & GitHub Sync
function openSettingsModal() {
  const { publicReadOnly } = getEditorAccess();
  dom.settingPublicReadOnly.checked = publicReadOnly;
  dom.settingEditorMode.value = state.settings.editorMode || 'auto';
  syncThemeSliderUI(state.settings.theme || 'auto');
  dom.settingCorsProxy.value = state.settings.corsProxy || '';
  dom.settingGithubRepo.value = state.settings.githubOwnerRepo || '';
  dom.settingGithubBranch.value = state.settings.githubBranch || 'main';
  dom.settingGithubPath.value = state.settings.githubPath || 'recipes.json';
  dom.settingGithubToken.value = state.settings.githubToken || '';
  dom.backupStatus.classList.add('hidden');
  dom.githubSyncStatus.classList.add('hidden');
  openModal('settingsModal');
}

function readSettingsFromForm() {
  const desiredPublicReadOnly = Boolean(dom.settingPublicReadOnly.checked);
  if (desiredPublicReadOnly !== Boolean(state.remoteCatalog.publicReadOnly)) {
    state.overlay.publicReadOnlyOverride = desiredPublicReadOnly;
  } else {
    state.overlay.publicReadOnlyOverride = null;
  }
  saveLocalOverlay(state.overlay);

  const next = saveSettings({
    ...state.settings,
    editorMode: dom.settingEditorMode.value || 'auto',
    theme: getThemeSliderValue(),
    corsProxy: dom.settingCorsProxy.value.trim(),
    githubOwnerRepo: dom.settingGithubRepo.value.trim(),
    githubBranch: dom.settingGithubBranch.value.trim() || 'main',
    githubPath: dom.settingGithubPath.value.trim() || 'recipes.json',
    githubToken: dom.settingGithubToken.value.trim(),
  });
  state.settings = next;
  applyTheme(next.theme);
  updateChromeUI();
  refreshActiveView();
  return next;
}

function refreshActiveView() {
  if (state.currentRecipeId) {
    const recipe = state.recipes.find((r) => r.id === state.currentRecipeId);
    if (recipe) {
      renderCookingView(recipe);
    } else {
      navigateToHome();
    }
  } else {
    renderShowcaseView();
  }
}

function handleExportJson() {
  const { publicReadOnly } = getEditorAccess();
  const json = buildExportPayload(state.recipes, { publicReadOnly });
  const blob = new Blob([`${json}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'recipes.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  dom.backupStatus.className = 'alert alert-success';
  dom.backupStatus.textContent = `Exported ${state.recipes.length} recipes to recipes.json.`;
  dom.backupStatus.classList.remove('hidden');
}

function handleImportJsonFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = parseImportedJson(String(reader.result || ''));
      let count = 0;
      for (const rec of imported) {
        upsertRecipe(rec);
        count += 1;
      }
      dom.backupStatus.className = 'alert alert-success';
      dom.backupStatus.textContent = `Imported and merged ${count} recipes.`;
      dom.backupStatus.classList.remove('hidden');
      if (!state.currentRecipeId) renderShowcaseView();
      showToast(`Imported ${count} recipes.`);
    } catch (err) {
      dom.backupStatus.className = 'alert alert-danger';
      dom.backupStatus.textContent = err.message || 'Could not parse JSON file.';
      dom.backupStatus.classList.remove('hidden');
    } finally {
      e.target.value = '';
    }
  };
  reader.readAsText(file);
}

async function handlePullFromRemote(fromSettingsModal = false) {
  const settings = fromSettingsModal ? readSettingsFromForm() : state.settings;
  const hasRepo = Boolean(settings.githubOwnerRepo && settings.githubOwnerRepo.includes('/'));

  dom.headerPullBtn.disabled = true;
  dom.pullGithubNowBtn.disabled = true;
  if (fromSettingsModal) {
    dom.githubSyncStatus.className = 'alert';
    dom.githubSyncStatus.textContent = hasRepo
      ? 'Pulling latest recipes.json directly from GitHub...'
      : 'Refreshing from ./recipes.json...';
    dom.githubSyncStatus.classList.remove('hidden');
  } else {
    showToast('Pulling latest recipes...');
  }

  try {
    const catalog = hasRepo ? await pullCatalogFromGitHub(settings) : await fetchStarterCatalog();
    state.remoteCatalog = catalog;
    if ((state.overlay.dirtyIds || []).length === 0 && (state.overlay.deletedIds || []).length === 0) {
      state.overlay = { ...createEmptyOverlay(), favorites: state.overlay.favorites, notes: state.overlay.notes };
      saveLocalOverlay(state.overlay);
    } else {
      state.overlay = reconcileOverlayWithRemote(catalog, state.overlay);
    }
    rebuildRecipes();
    updateChromeUI();
    refreshActiveView();

    const msg = `Pulled latest cookbook (${catalog.recipes.length} recipes).`;
    if (fromSettingsModal) {
      dom.githubSyncStatus.className = 'alert alert-success';
      dom.githubSyncStatus.textContent = msg;
      dom.githubSyncStatus.classList.remove('hidden');
    }
    showToast(msg);
  } catch (err) {
    if (fromSettingsModal) {
      dom.githubSyncStatus.className = 'alert alert-danger';
      dom.githubSyncStatus.textContent = `Pull failed: ${err.message}`;
      dom.githubSyncStatus.classList.remove('hidden');
    }
    showToast(`Pull failed: ${err.message}`);
  } finally {
    dom.headerPullBtn.disabled = false;
    dom.pullGithubNowBtn.disabled = false;
  }
}

async function handleGitHubSync(fromSettingsModal = false) {
  const settings = fromSettingsModal ? readSettingsFromForm() : state.settings;
  if (!isGitHubSyncConfigured(settings)) {
    openSettingsModal();
    dom.githubSyncStatus.className = 'alert alert-warning';
    dom.githubSyncStatus.textContent = 'Enter your GitHub repository (owner/repo) and Personal Access Token first.';
    dom.githubSyncStatus.classList.remove('hidden');
    return;
  }

  const { publicReadOnly } = getEditorAccess();

  dom.headerSyncBtn.disabled = true;
  dom.syncGithubNowBtn.disabled = true;
  if (fromSettingsModal) {
    dom.githubSyncStatus.className = 'alert';
    dom.githubSyncStatus.textContent = 'Committing recipes.json to GitHub...';
    dom.githubSyncStatus.classList.remove('hidden');
  } else {
    showToast('Syncing recipes.json to GitHub...');
  }

  try {
    const result = await syncRecipesToGitHub(state.recipes, settings, { publicReadOnly });
    state.settings = saveSettings({ ...settings, lastSyncedAt: result.syncedAt });

    // Clear dirty flags and hold snapshot until GitHub Pages finishes rebuilding
    state.overlay.dirtyIds = [];
    state.overlay.deletedIds = [];
    state.overlay.pendingPagesSyncAt = result.syncedAt;
    state.overlay.publicReadOnlyOverride = null;
    saveLocalOverlay(state.overlay);

    state.remoteCatalog = {
      updatedAt: result.syncedAt,
      publicReadOnly,
      recipes: state.recipes.map((r) => ({ ...r, updatedAt: r.updatedAt || result.syncedAt })),
    };

    rebuildRecipes();
    updateChromeUI();
    refreshActiveView();

    const successMsg = 'Synced recipes.json to GitHub! Other devices can pull or reload shortly.';
    if (fromSettingsModal) {
      dom.githubSyncStatus.className = 'alert alert-success';
      dom.githubSyncStatus.innerHTML = result.commitUrl
        ? `<span>${successMsg}</span> <a href="${escapeHtml(sanitizeUrl(result.commitUrl))}" target="_blank" rel="noopener noreferrer">View commit</a>`
        : successMsg;
      dom.githubSyncStatus.classList.remove('hidden');
    }
    showToast(successMsg);
  } catch (err) {
    if (fromSettingsModal) {
      dom.githubSyncStatus.className = 'alert alert-danger';
      dom.githubSyncStatus.textContent = `Sync failed: ${err.message}`;
      dom.githubSyncStatus.classList.remove('hidden');
    }
    showToast(`GitHub sync failed: ${err.message}`);
  } finally {
    dom.headerSyncBtn.disabled = false;
    dom.syncGithubNowBtn.disabled = false;
  }
}

// Global Event Wiring
function wireGlobalEvents() {
  window.addEventListener('hashchange', handleRouteChange);

  dom.openAddModalBtn.addEventListener('click', openRecipeModalForAdd);
  dom.openSettingsBtn.addEventListener('click', openSettingsModal);
  dom.headerPullBtn.addEventListener('click', () => handlePullFromRemote(false));
  dom.headerSyncBtn.addEventListener('click', () => handleGitHubSync(false));

  dom.footerEditorToggleBtn?.addEventListener('click', () => {
    const { canEdit } = getEditorAccess();
    const nextMode = canEdit ? 'reader' : 'owner';
    state.settings = saveSettings({ ...state.settings, editorMode: nextMode });
    updateChromeUI();
    refreshActiveView();
    showToast(
      nextMode === 'reader'
        ? 'Previewing Public Reader Mode (editing hidden).'
        : 'Owner Mode unlocked on this browser.'
    );
  });

  // Modal close buttons & backdrop clicks
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });

  [
    [dom.recipeModalBackdrop, 'recipeModal'],
    [dom.settingsModalBackdrop, 'settingsModal'],
    [dom.confirmModalBackdrop, 'confirmModal'],
  ].forEach(([backdrop, id]) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(id);
    });
  });

  // Escape & Focus Trap inside active modal
  document.addEventListener('keydown', (e) => {
    if (!state.activeModalId) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal(state.activeModalId);
      return;
    }
    if (e.key === 'Tab') {
      const modalEl = document.getElementById(state.activeModalId);
      if (!modalEl) return;
      const focusables = getFocusableElements(modalEl);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // Import tabs & actions
  document.querySelectorAll('[data-import-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchImportTab(btn.getAttribute('data-import-tab')));
  });

  dom.importUrlInput.addEventListener('input', () => checkDuplicateUrl(dom.importUrlInput.value));
  dom.fetchUrlBtn.addEventListener('click', handleUrlFetchImport);
  dom.parsePastedHtmlBtn.addEventListener('click', handlePastedHtmlOrTextImport);
  dom.parsePlainTextBtn.addEventListener('click', handlePlainTextImport);
  dom.importRecipeFileInput?.addEventListener('change', handleRecipeFileInputChange);
  if (dom.recipeFileDropzone) {
    const prevent = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    ['dragenter', 'dragover'].forEach((evt) => {
      dom.recipeFileDropzone.addEventListener(evt, (e) => {
        prevent(e);
        dom.recipeFileDropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dom.recipeFileDropzone.addEventListener(evt, (e) => {
        prevent(e);
        dom.recipeFileDropzone.classList.remove('is-dragover');
      });
    });
    dom.recipeFileDropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) processUploadedRecipeFile(file);
    });
  }
  dom.recipeForm.addEventListener('submit', handleRecipeFormSubmit);
  dom.formImage.addEventListener('input', () => updateImageFieldUI());
  dom.formImage.addEventListener('paste', () => setTimeout(() => updateImageFieldUI({ immediate: true }), 0));
  dom.resolveGooglePhotosBtn.addEventListener('click', handleResolveGooglePhotosClick);
  dom.formImageFileInput.addEventListener('change', handleImageFileUpload);
  dom.formImagePreview.addEventListener('error', () => {
    const raw = dom.formImage.value.trim();
    if (!raw || latestImagePreviewValue !== raw) return;
    dom.formImagePreviewWrap.classList.add('hidden');
    const kind = classifyImageUrl(raw);
    if (kind === 'google-direct') {
      setImageNotice(
        'This Google Photos image link failed to load (it may have expired or require sign-in). Use Upload Photo instead.',
        'warning',
        false
      );
    } else if (kind !== 'google-share' && kind !== 'google-private') {
      setImageNotice(
        'That link did not load as an image. It may be a webpage rather than a direct image URL, or the host may block embedding. Try Upload Photo instead.',
        'warning',
        false
      );
    }
  });

  // Settings actions
  dom.settingTheme.addEventListener('change', (e) => {
    const target = e.target;
    if (target && target.name === 'settingThemeRadio') {
      const nextTheme = target.value;
      state.settings = saveSettings({ ...state.settings, theme: nextTheme });
      applyTheme(nextTheme);
    }
  });
  dom.exportJsonBtn.addEventListener('click', handleExportJson);
  dom.importJsonInput.addEventListener('change', handleImportJsonFile);
  dom.restoreStartersBtn.addEventListener('click', () => {
    state.overlay.deletedIds = [];
    saveLocalOverlay(state.overlay);
    rebuildRecipes();
    updateChromeUI();
    refreshActiveView();
    dom.backupStatus.className = 'alert alert-success';
    dom.backupStatus.textContent = 'Restored all recipes from recipes.json.';
    dom.backupStatus.classList.remove('hidden');
  });

  dom.toggleTokenVisibilityBtn.addEventListener('click', () => {
    const isPass = dom.settingGithubToken.type === 'password';
    dom.settingGithubToken.type = isPass ? 'text' : 'password';
    dom.toggleTokenVisibilityBtn.textContent = isPass ? 'Hide' : 'Show';
  });

  dom.saveSettingsBtn.addEventListener('click', () => {
    readSettingsFromForm();
    dom.githubSyncStatus.className = 'alert alert-success';
    dom.githubSyncStatus.textContent = 'Settings saved locally in your browser.';
    dom.githubSyncStatus.classList.remove('hidden');
  });

  dom.pullGithubNowBtn.addEventListener('click', () => handlePullFromRemote(true));
  dom.syncGithubNowBtn.addEventListener('click', () => handleGitHubSync(true));

  dom.discardLocalChangesBtn.addEventListener('click', () => {
    openConfirmDialog({
      title: 'Discard Unsynced Local Changes?',
      description: 'This clears any local-only recipes, edits, and deletions on this browser and reloads from recipes.json.',
      confirmLabel: 'Discard Local Changes',
      onConfirm: async () => {
        state.overlay = createEmptyOverlay();
        saveLocalOverlay(state.overlay);
        state.remoteCatalog = await fetchStarterCatalog();
        rebuildRecipes();
        updateChromeUI();
        refreshActiveView();
        dom.githubSyncStatus.className = 'alert alert-success';
        dom.githubSyncStatus.textContent = 'Discarded local changes and reloaded recipes.json.';
        dom.githubSyncStatus.classList.remove('hidden');
        showToast('Local cache cleared.');
      },
    });
  });
}

async function init() {
  applyTheme(state.settings.theme);
  wireGlobalEvents();

  state.remoteCatalog = await fetchStarterCatalog();
  state.overlay = reconcileOverlayWithRemote(state.remoteCatalog, state.overlay);
  rebuildRecipes();
  updateChromeUI();
  await handleRouteChange();
}

init();
