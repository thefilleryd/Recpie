# `recipes.json` Schema Reference

Only update `recipes.json` when the user explicitly asks to add the extracted
recipe to the GitHub Pages recipe app.

Top-level structure:

```json
{
  "version": 1,
  "updatedAt": "<ISO-8601 timestamp>",
  "publicReadOnly": false,
  "recipes": [ ... ]
}
```

Each entry in `recipes`:

```json
{
  "id": "<slug>-<5-char-alphanumeric>",
  "title": "<Recipe title>",
  "summary": "<Short summary or empty string>",
  "image": "<Image URL or empty string>",
  "prepTime": 0,
  "cookTime": 0,
  "servings": 4,
  "tags": ["Tag1", "Tag2"],
  "ingredients": [
    "<quantity unit ingredient>"
  ],
  "instructions": [
    "<Step 1 text without leading number>",
    "<Step 2 text without leading number>"
  ],
  "sourceUrl": "<Original URL>",
  "notes": "<Concise extra tips, equipment, storage, or empty string>",
  "favorite": false,
  "isStarter": false,
  "updatedAt": "<ISO-8601 timestamp>"
}
```

Field notes:
- `prepTime` and `cookTime` are integer minutes (`0` if unspecified).
- `servings` is a positive integer.
- `instructions` entries are plain step strings without leading `1.` numbering.
- Check for an existing entry with the same `sourceUrl` before appending to
  avoid duplicates.
- Update top-level `updatedAt` whenever `recipes` is modified.
