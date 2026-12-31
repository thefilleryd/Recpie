---
name: recipe-link-to-file
description: >-
  Extracts a complete recipe from a user-provided URL and saves all cooking
  instructions and practical information to a standalone Markdown file. Use this
  skill whenever the user provides a link to a recipe and asks to save, export,
  document, or extract how the recipe is made into a file.
---

# Recipe Link to File

Extract every relevant cooking detail from a recipe URL—when a recipe is actually
found—and write a clean, self-contained Markdown file covering everything needed
to prepare, cook, store, and serve the dish.

## Workflow

### 1. Validate the Input

- Confirm the user provided a URL (`http://` or `https://`). If missing or
  malformed, ask for the link and stop.
- Check whether the user requested a specific output path or filename; otherwise
  default to `recipes/<slug>.md` in the workspace root (lowercase, hyphenated
  ASCII slug from the recipe title).
- If the target file already exists, ask before overwriting unless the user
  explicitly asked to replace or update it.

### 2. Fetch the Page Safely

Try the lightest reliable method first and escalate only as needed:

1. **Web search / page lookup:** Use available web tools to fetch the recipe
   page content for the exact URL.
2. **Browser inspection (if JS-rendered or incomplete):** If the page relies on
   client-side rendering, expandable tabs, or hides the recipe card behind
   interactive elements, delegate reading the exact URL to the `browser`
   subagent.
3. **Structured data + full article:** When accessible, read **both** structured
   metadata (JSON-LD `script[type="application/ld+json"]` with `@type: "Recipe"`,
   microdata, or print-friendly recipe cards) **and** the article body for
   extra cooking details (technique tips, equipment, make-ahead notes,
   substitutions, troubleshooting, storage, freezing, and reheating).

#### When No Recipe Is Found or Access Is Blocked

- If the URL returns 404/error, requires login, is paywalled, blocks automated
  access, or shows a CAPTCHA/anti-bot challenge, **do not bypass it**. Stop and
  tell the user clearly what blocked access, and offer to extract the recipe if
  they paste the text or HTML.
- If the page loads but does **not** contain a concrete recipe (e.g., homepage,
  article without instructions, roundup/listicle of links), report that no
  recipe was found and list any candidate recipe links if visible. **Do not
  create an output file or invent missing ingredients/steps.**

### 3. Extract All Practical Cooking Information

Capture every detail relevant to **how the recipe is made**, while stripping
unrelated filler (ads, life stories, affiliate pitches, comment threads):

- **Core metadata:** Title, original source URL, author/site name, retrieval
  date, brief description/summary, cuisine/category/diet tags, image URL (if
  present), and yield/servings.
- **Timings:** Prep time, active cook/bake time, passive time (resting,
  chilling, rising, marinating, freezing), and total time.
- **Equipment:** Special tools, pan/dish sizes, molds, thermometers, or mixers
  mentioned anywhere in the recipe or notes.
- **Ingredients:** Every ingredient with exact quantity, unit, prep state
  (e.g., *finely diced*, *room temperature*, *sifted*), and optionality.
  Preserve ingredient groups (e.g., *Dough*, *Filling*, *Sauce*, *Topping*) and
  inline alternatives.
- **Instructions:** Complete numbered steps in order, keeping exact
  temperatures (including oven mode such as fan/convection/varmluft vs.
  conventional), durations, heat levels, rack positions, mixing speeds, and
  visual/texture/internal-temperature doneness cues. Include sub-recipes or
  finishing/assembly steps.
- **Notes, Tips & Variations:** Chef notes, common pitfalls/troubleshooting,
  substitutions, dietary swaps, flavor variations, scaling notes, and serving
  suggestions found on the page.
- **Make-Ahead, Storage & Reheating:** Cooling, fridge/freezer lifetimes,
  containers, and reheating instructions if provided.
- **Nutrition:** Per-serving nutrition values only if explicitly published on
  the page.

#### Fidelity Rules

- Keep the recipe's **original language** unless the user asks for a
  translation.
- Preserve exact measurements and wording for critical techniques; never
  paraphrase away temperatures, times, ratios, or safety notes.
- Never guess or hallucinate missing fields (if a field like nutrition or
  equipment is absent, omit that optional section).

### 4. Write the Output File

1. Read [recipe-template.md](./resources/recipe-template.md) and populate it
   with the extracted data.
2. Omit optional sections that have no information on the source page so the
   file stays clean and accurate.
3. Save the file using `write_file` to `recipes/<slug>.md` (or the user's
   requested path).

#### Optional Website Integration (`recipes.json`)

Only if the user explicitly asks to also add the recipe to this repository's
web app (`recipes.json`), read
[recipes-json-schema.md](./references/recipes-json-schema.md) and append a
matching entry to `recipes.json`. Leave `recipes.json` untouched by default.

### 5. Verify and Report

Before finishing, verify the saved file:

- Confirm the file exists, is non-empty, and has valid Markdown formatting.
- Cross-check against the source that all ingredient groups/items and all
  instruction steps (with exact times, temperatures, and cues) are included.
- Confirm the source URL and retrieval date are recorded, and no unrelated blog
  fluff or fabricated details remain.

Reply concisely with a clickable link to the saved file, a one-line summary
(title, servings, total time if listed), and note any fields that were missing
from the source page.
