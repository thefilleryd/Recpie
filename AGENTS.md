# Git Workflow

After finishing code changes in this repository:

1. Use `git` if available on `PATH`; otherwise use `& "C:\Program Files\Git\cmd\git.exe"` in PowerShell.
2. Stage only the files modified for the task. Do not stage unrelated or untracked files (such as `recipes/`) unless explicitly asked.
3. Commit with a clear, concise message describing the change.
4. Run `git pull --rebase origin main` before pushing (the app also commits updates to `recipes.json` directly on GitHub).
   - If a rebase conflict occurs, stop and report it rather than discarding changes.
5. Run `git push origin main` (never force-push unless explicitly asked).
