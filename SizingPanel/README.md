# SizingPanel — Ecom Image Editing Library

Photoshop panel + modular script library for the "Sizing and Structure Panel"
described in [`../Master_Prompt.md`](../Master_Prompt.md). That document is
the full functional spec; this README is the map of where each piece of it
lives in code, plus how to keep the library maintainable across a 100+
person team as categories are added or changed.

## Folder Structure

```
SizingPanel/
├── lib/
│   ├── Config.jsx            # single source of truth: version, tab->CSV map, CSV columns, Guide_Mode table
│   ├── Utils.jsx             # centralized alert() + log-to-file
│   ├── Panel.jsx             # ScriptUI window, wired straight into ImageProcessing.jsx on Submit
│   ├── ImageProcessing.jsx   # orchestrates the per-image pipeline
│   ├── CropRequirement.jsx   # Guide_Mode-driven crop logic (applyGuideCrop) — Onfigure tab only
│   ├── Selection.jsx         # Select Subject / OL channel selection
│   ├── Shadow.jsx            # 5 shadow/reflection options
│   └── FileSaveClose.jsx     # save-to-Completed / close-without-saving
├── csv/
│   ├── ONFIGURE.csv          # one CSV per category tab — ONFIGURE.csv is populated with real reference rows; the rest are header-only templates
│   ├── VENDOR.csv
│   ├── EURO.csv
│   ├── CHESHIRE.csv
│   ├── STILL_OFF_FIGURE.csv
│   ├── MARKETPLACE.csv
│   ├── PHOTOGRAPHY.csv
│   └── USERS.csv             # Panel.jsx's User dropdown source — single "Username" column, separate schema from the 7 above
├── tools/
│   ├── validate_csv.py       # pre-flight schema check, run before distributing a CSV update
│   └── generate_previews.py  # regenerates PreviewImages/previews/*.png, letterboxed to each item's CSV canvas aspect ratio
├── PreviewImages/            # reference photos for the panel's Preview box — see PreviewImages/README.md
(runtime files — SizingPanel.log, LastUser/LastTab/LastSession.txt — live in the per-user
 app-data folder, e.g. ~/Library/Application Support/SizingPanel, not here)
```

The full pipeline is implemented end to end: `Panel.jsx` → `Selection.jsx` → `CropRequirement.jsx`/`ImageProcessing.jsx` → `Shadow.jsx` → `FileSaveClose.jsx`, including a live preview thumbnail in the panel. The Solid Color fill and adjustment-layer Action Manager recipes (`ColorCorrection.jsx`) come from a real batchPlay capture on the target Photoshop install, not guesses; `Shadow.jsx`'s Drop Shadow keys are still community-sourced — confirm them against a ScriptListener capture in your Photoshop version before production use.

## Adding or changing a category

1. Add/edit the row in the relevant CSV under `csv/` — never in code.
2. Set `Guide_Mode` to one of `None` / `Top` / `Bottom` / `Between`.
   `CropRequirement.jsx` reads this column generically; no code change is
   needed for a new `Main_Category` as long as the row is valid.
3. Run the validator before sending the update to the team:
   ```bash
   python3 tools/validate_csv.py
   ```
   or target one file: `python3 tools/validate_csv.py csv/ONFIGURE.csv`
4. Bump `Config.PANEL_VERSION` in `lib/Config.jsx` so the credit line in
   the panel footer reflects the new build, and roll out to a small pilot
   group before pushing to all 100+ users — a bad `Guide_Mode` value would
   otherwise break every user's run simultaneously, since crop logic is
   fully CSV-driven.

## Adding a new tab entirely

Add one entry to `Config.CATEGORY_TABS` (label + CSV filename) and drop the
matching CSV into `csv/`. `Panel.jsx` builds tabs from this list — it should
never hardcode a tab name.

## Logging

`Utils.log()` writes to `SizingPanel.log` in the per-user app-data folder (e.g. `~/Library/Application Support/SizingPanel` on Mac, `%APPDATA%\SizingPanel` on Windows). If a user
reports a failed run, ask for that file instead of a verbal description —
`ImageProcessing.jsx` logs the failing step and exception via
`Utils.logError()`.

## Conventions

- No category names hardcoded outside `lib/Config.jsx` and the CSVs.
- No Drop Shadow logic outside the two functions in `lib/Shadow.jsx` that
  the spec scopes it to (`leftBottomShadow`, `bottomShadow`).
- All operator-facing messages go through `Utils.notify()`, not a bare
  `alert()`, so wording stays consistent and gets logged automatically.
