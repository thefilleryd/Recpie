# Prompt for Antigravity: Personal Recipe Webpage (GitHub Pages)

Build a clean, fast, responsive personal recipe web application designed to be hosted as a static site on **GitHub Pages** (`./` relative paths, zero required backend server).

---

## 1. Core Features & Cooking Experience

### Recipe Showcase & Detail View
- **Card Grid:** Display saved recipes in a responsive card grid showing title, image (with graceful fallback placeholder), prep/cook time, category/diet tags, and a short summary.
- **Distraction-Free Cooking Mode:** Clicking a recipe opens a readable cooking view with:
  - **Screen Wake Lock (`navigator.wakeLock`):** A toggle (enabled by default in recipe view) that keeps the phone/tablet screen awake while cooking.
  - **Interactive Checklists:** Tap-to-check ingredient checkboxes and click-to-highlight active instruction steps so it is easy to keep track while cooking.
  - **Serving Size Scaler:** Quick multipliers (`0.5x`, `1x`, `2x`, `3x`, or custom servings) that dynamically scale numeric ingredient quantities.
  - **Unit Toggle:** Ability to switch between original units and metric (`g`, `ml`, `dl`).
  - **Source Attribution & Personal Notes:** Display original source URL (if imported) and an editable personal notes section (e.g., seasoning tweaks).
- **Starter Data:** Load initial recipes from a local `recipes.json` file (with realistic starter recipes included) so the site works out of the box.

---

## 2. Smart Search & Discovery
- **Live Multi-Term Search:** Search across recipe titles, tags, instructions, and ingredients.
- **"What's in My Fridge?" Ingredient Matching:** Support comma-separated ingredient queries (e.g., `chicken, garlic, lemon`) that match recipes containing **all** listed ingredients.
- **Quick Filter Chips:** Filter by tags/categories (e.g., *Quick Meals*, *Vegetarian*, *Baking*, *Favorites*) with a one-click reset.

---

## 3. Add, Import & Edit Recipes

### "Add Recipe" Modal / View
Support two import workflows that both populate an **editable review form** (Title, Summary, Prep/Cook Time, Servings, Tags, Ingredients list, Step-by-step Instructions, Source URL) before saving:

1. **Import from Link (URL):**
   - Accept a recipe URL and check for duplicate URLs already saved.
   - Parse structured recipe data—prioritizing **JSON-LD (`@type: "Recipe"`)** metadata, with fallback HTML parsing for ingredient/step lists.
   - **CORS Handling:** Because static GitHub Pages apps run in the browser, attempt direct fetch first, then automatically fall back to a configurable CORS proxy (with an editable proxy URL in Settings) and provide a **Paste Page HTML / Plain Text** fallback if a site blocks external requests.

2. **Import from Plain Text:**
   - Accept pasted unstructured recipe text (copied from blogs, messages, or notes).
   - Automatically split and structure the text into title, ingredients (detecting quantities/units), and numbered preparation steps that the user can refine in the review form.

### Full CRUD Management
- Allow creating recipes from scratch, editing any existing recipe, favoriting recipes, and deleting recipes (with confirmation).

---

## 4. Storage & GitHub Pages Sync
- **Local Persistence:** Store user-added, edited, and favorited recipes in `localStorage`, seamlessly merged with the repository's `recipes.json`.
- **JSON Backup & Restore:** Provide **Export `recipes.json`** and **Import JSON** buttons for manual backups.
- **Optional Direct GitHub Sync (Cross-Device Persistence):**
  - Include a Settings panel where the user can optionally enter their GitHub `owner/repo`, branch, file path (`recipes.json`), and a fine-grained **GitHub Personal Access Token** (stored locally in `localStorage` only).
  - When configured, provide a **"Sync to GitHub"** button that commits the updated `recipes.json` directly to the repository via the GitHub Contents API so new recipes appear on all devices once GitHub Pages rebuilds.

---

## 5. Technical & UX Requirements
- **GitHub Pages Compatibility:** Ensure all asset paths, fetches (`./recipes.json`), and client-side routing work inside a repository subpath (`https://<username>.github.io/<repo-name>/`).
- **Styling & Accessibility:** Use semantic HTML, modern responsive CSS with automatic/toggleable **Light & Dark Mode**, high-contrast typography readable at arm's length in a kitchen, and keyboard-accessible modals.