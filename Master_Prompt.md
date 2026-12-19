# Master Prompt — Ecom Image Editing: "Sizing and Structure Panel"

*Prompt for Claude Code, written as if instructed by a senior developer.*

## 1. Project Overview

Build a Photoshop scripting panel called **"Sizing Panel"** ("Sizing and Structure Panel" in the UI) that standardizes e-commerce product image cropping, sizing, and shadow/reflection creation across a 100+ person production team.

- **Host application:** Adobe Photoshop 2023 through the latest release
- **Operating systems:** macOS and Windows
- **Team size:** 100+ users
- **Reference assets:** A sample panel screenshot (attached) defines the exact UI to replicate. A sample CSV (with reference columns) defines the exact data structure per category.
- **User list:** A predefined list of usernames, sourced from a `.csv` file, populates the panel's User dropdown.

The panel handles **2 image categories**, each with its own independent CSV configuration file (Euro, Cheshire, Still/Off-Figure, Marketplace and Photography were removed):

1. Vendor
2. On-Figure

## 2. Script Architecture Requirements

Structure the codebase as a **modular library**, not a single monolithic script. Each category's cropping and processing rules must be handled independently so that updating one category never risks breaking another.

Create a single **library folder** containing:

| File | Responsibility |
|---|---|
| `Panel.jsx` | UI panel logic |
| `ImageProcessing.jsx` | Core image processing operations |
| `CropRequirement.jsx` | Category-specific cropping logic |
| `Selection.jsx` | Selection methods (Select Subject, OL/channel-based selection, etc.) |
| `Shadow.jsx` | Shadow/reflection processing |
| `FileSaveClose.jsx` | File saving and closing operations |

Each file must be independently maintainable — a change to one category's cropping logic must not require touching unrelated files. All files live in one library folder for team-wide consistency and easy reference across the 100+ user base.

## 3. CSV Data Structure

Each of the 2 categories maintains its own independent CSV file, following a common column structure:

`Main_Category, Sub_Category, Width, Width_Unit, Height, Height_Unit, Resolution, Top, Top_Unit, Bottom, Bottom_Unit, Left, Left_Unit, Right, Right_Unit, Vertical_Alignment, Horizontal_Alignment, Selection_Type, Comments, Guide_Mode`

(reference: `ONFIGURE.csv` as the sample structure; other categories follow the same schema).

Each row defines, at minimum: Main Category, Subcategory, Margins, Units, Image Size, Canvas Size, and Alignment. A sample CSV with reference columns will be provided to lock in exact field names.

**Design rule:** All crop/margin/alignment logic must be driven entirely by CSV values (especially `Guide_Mode`) — never by hardcoded category names — so new Main_Categories work automatically as long as their CSV row is filled in correctly.

## 4. Panel.jsx — UI Specification

Build the panel UI to match the attached screenshot exactly, titled **"Sizing and Structure Panel."** Every element below must be present.

**Implementation note:** built as a classic ScriptUI `Window("dialog", ...)` in `Panel.jsx` (matching the rest of this library's classic ExtendScript/Action Manager approach, not a UXP HTML panel). `runSizingPanel()` is the entry point for `File > Scripts > Browse…`; it guards on at least one open document, then calls `buildPanel()`, which builds the window, shows it modally, and on Submit calls straight into `ImageProcessing.jsx`'s `processImage()`/`processAllOpenImages()` before closing. Two things called out in the Section 4 spec are not exposed as UI controls, since neither has a listed element to attach to: `Selection_Type` (Select Subject vs. OL) is read directly from the matched CSV row rather than chosen by the operator, and 4:5/1:1 aspect-ratio cropping (Section 6, point 7) has no control here — call `ImageProcessing.jsx`'s functions directly with an `aspectRatio` argument if that's needed outside the panel.

### 4.1 Header Section
- Live summary line: `Main_Category: [value] | Sub_Category: [value]`
- Static instructional line below it: *"Pick a category and item, check the preview, then Submit to apply it (runs Layer Structure → CSV sizing → Final_Structure → TIFF saved to [path])"*

### 4.2 User Selection
- Label: **"User:"**
- Dropdown populated with a predefined list of usernames (from CSV)
- If Submit is clicked with no user selected: alert **"Please select a username."**

### 4.3 Category Tabs
Horizontal tab bar with 2 tabs, each loading its own corresponding CSV data source:
- Onfigure
- Vendor Chrome

### 4.4 Search Bar
- Full-width search input directly below the tabs
- Typing a keyword (e.g., "Umbrella") filters and displays matching results across both `Main_Category` and `Sub_Category` lists
- The selected `Main_Category` (and `Sub_Category`) stays highlighted while it still matches the keyword; if it is filtered out the selection is cleared. When exactly one `Main_Category` remains and none is selected, it opens automatically so its matching `Sub_Category` items show. *(Implemented in `Panel.jsx`'s `refreshMainCategoryList()` / `refreshSubCategoryList()` / `searchInput.onChanging`.)*

### 4.5 Three-Column Layout

**Column 1 — Main_Category**
- Scrollable list (e.g., COSMETICS, HOME PRODUCTS, ADULT_SHOE, KIDS, KIDS_SHOE, HANDBAGS, GENERAL-PRODUCTS, JEWELRY, ACCESSORIES, TECH_ACCESSORIES, EDITORIAL_ALT)
- Selected item highlighted

**Column 2 — Sub_Category**
- Scrollable list of sub-category sizes tied to the selected Main_Category
- Format: `[Size Code]` only (e.g., `800*1000`)
- Selected item highlighted

**Column 3 — Preview**
- Checkbox labeled **"Preview"** to toggle live image preview on/off
- Image preview box showing the current product image *(Implemented as `findReferenceImage()` in `Panel.jsx`: looks up a reference photo named `<Main_Category>__<Sub_Category>.png` — both sides run through `sanitizeForFilename()` (uppercase, non-alphanumeric runs squashed to `_`, trimmed) — in `SizingPanel/PreviewImages/previews/`; see `PreviewImages/README.md`. Those preview files are generated by `tools/generate_previews.py`, which letterboxes each source photo on white to match its CSV row's own canvas aspect ratio (Width x Height) at a fixed width (`Config.PREVIEW_TARGET_WIDTH`) — so the file's own baked-in pixel size is already correct and the panel just displays it directly (with a defensive fit-to-box fallback via `computeFitSize()`/`readPngDimensions()` for anything not produced by that script). This is the only preview source — the panel never opens, duplicates, or resizes the operator's currently-open document. No matching reference photo (expected for tabs like Onfigure, whose Sub_Category is a size code rather than an item name) just means no preview for that combination; `setPreviewImageSafely()` also guards every assignment so a bad/unloadable image file can never crash the panel.)*
- "Selected Item" panel below the preview, showing:
  - `Canvas: [Width x Height px]`
  - `Margins T|B|L|R: [Top | Bottom | Left | Right]`
  - `Align V/H: [Vertical | Horizontal]`
  - `Resolution: [value] ppi`
  - `Comments: [text or "No comments"]`
  - *(All five implemented as `updateSelectedItemPanel()` in `Panel.jsx`, reading straight from the matched CSV row.)*

### 4.6 Footer Controls
- Checkbox: **"Apply this action to all open images"**
- Buttons (left to right): **Cancel**, **Submit** — after Submit, run the script and close the panel
- Status line above the footer: `Selected "[value]" — click Submit to apply.`
- Bottom-right credit line: **Script Developed by Ravindar Ramu**

### 4.7 Functional Requirements
- Selecting a Main_Category dynamically updates the Sub_Category list
- Selecting a Sub_Category dynamically updates the Preview and Selected Item details
- All values (Canvas, Margins, Align, Resolution, Comments) are pulled live from the active category's CSV
- Each of the 2 tabs maintains its own independent CSV, sharing the same column structure

### 4.8 Fluid layout and remembered session
- **Fluid layout:** the window is created resizeable and opens at ~62% x 78% of the primary screen (clamped 760x560 minimum, 1400x1000 maximum, and never taller than the screen) so it works from a 14" laptop to a 32" monitor on Mac and Windows. Every container uses `["fill","fill"]` alignment, so the Main/Sub category lists grow with the window and a scrollbar only appears when a list genuinely has more rows than fit. The preview image stays at its native pixel size (previews are baked at `PREVIEW_TARGET_WIDTH`); its fitted size is cached and re-applied on resize without touching disk.
- **Remembered session:** `LastSession.txt` (per user, stored in `Config.USER_DATA_FOLDER` = the OS per-user app-data folder + `/SizingPanel` — e.g. `~/Library/Application Support/SizingPanel` — not in the library folder, so the library can sit on a shared/read-only SharePoint, OneDrive or network location; `key=value` lines) stores the last window size (`size=WxH`, ignored if it no longer fits the current screen) and each tab's last pick (`sel.<Tab label>=Main_Category|Sub_Category`). Both are written when the panel closes (Submit or Cancel) and restored on open / on tab switch if the pick still exists in that tab's CSV. Restoring drives the normal list handlers with layout suppressed, followed by one combined relayout.

### 4.9 Selection source (Auto / Select Subject / OL channel)
A "Selection source" dropdown (remembered in `LastSession.txt` as `source=`) chooses where the subject selection comes from:
- **Auto** (default): uses the document's alpha channel named `ol` (`Config.OL_CHANNEL_NAME`; matched case-insensitively, so an existing `OL` channel is also found) if it exists, otherwise Select Subject. Decided per document, so "Apply to all open images" handles a mixed batch.
- **Select Subject**: always Select Subject (refined with Select and Mask), ignoring any OL channel.
- **OL channel (Alpha)**: always the OL channel; a document without one is skipped with an alert naming the file — never a silent fallback.

`Selection.jsx`'s `resolveSelectionType()` turns the request into the actual source once per document at the top of `processImage()`, and that resolved value is used in all three places a selection is needed: Step 3-5's Layer 0 mask (`applySelection()`), the Onfigure width-crop subject-centre detection (`applyCsvDerivedAspectRatio()`), and the final `Image` layer mask (`createFinalImageStructure()`, which previously always ran Select Subject regardless). With OL, the channel is loaded as-is — no Select Subject and no refinement. The CSV `Selection_Type` column no longer drives this; the panel dropdown does.

**OL channel registration:** sizing (`fitImageToCanvasWithMargins()`) moves layers into position with `layer.translate()`; a layer's own mask moves with it, but alpha channels do not — so an unmodified OL channel ended up displaced from the image, and the final `Image` mask built from it landed in the wrong place. `syncChannelFromLayerMask()` (Selection.jsx) fixes this: in OL mode, `deleteMaskAndCreateBackground()` first loads `Layer 0`'s mask (which was built from OL and moved with the layer, so it is always correct) as a selection and stores it back over the `OL` channel, then deletes the mask. If that fails the image is not processed further and an alert names the file. Side effect: the delivered TIFF's `OL` channel is now registered to the final image.

## 5. Image Processing Requirements

- Support both **single-image** and **batch** processing modes.
- **Batch mode:** the "Apply this action to all open images" checkbox applies the currently selected category/subcategory settings identically to every open file (no per-file lookup).
- **On Submit success:**
  - Save processed file(s) to a designated **"Completed"** folder
  - Output format: **.TIF**, preserving all layers
  - The original source file must remain unedited — no changes saved back to it
  - After saving the processed file, the source file must automatically close without saving edits

### 5.1 Photoshop Processing Steps

**Step 0a — Source copy with alpha:** if the source image has any alpha channel, a copy of it exactly as it is (layers and alpha channel(s) kept, original size) is saved as `<source name>.tif` in an `Alpha` folder next to the source (`Config.ALPHA_FOLDER_NAME`), before any sizing or scaling. *(Implemented as `saveSourceCopyWithAlpha()` in `FileSaveClose.jsx`, called first in `processImage()`; saved with `asCopy = true`; failures are logged and non-blocking.)*

**Step 0 — Color profile:** *(runs after the document state is reset — no selection, composite RGB channels active — via `resetDocumentState()` in `Selection.jsx`; if Convert to Smart Object fails, `logDocumentState()` logs the document's mode, layers and channels for diagnosis.)*  before anything else, every image is converted (Edit > Convert to Profile) to **sRGB IEC61966-2.1** (`Config.COLOR_PROFILE_NAME`), whatever it was tagged with; images already in that profile are skipped. *(Implemented as `convertToWorkingProfile()` in `ImageProcessing.jsx`, called at the start of `processImage()` via Action Manager `convertToProfile` — not `doc.convertProfile()`, which needs the `Intent` enum global. A failure is logged and non-blocking.)*

1. **Unlock and Convert Background Layer** — Unlock the background layer, keep the default name `Layer 0`, convert it to a Smart Object. If a differently-named layer is at the bottom, rename it to `Layer 0`. *(Implemented as `unlockAndConvertBackgroundLayer()` in `Selection.jsx`.)*
2. **Convert Other Layers** — Any layer other than the bottom layer becomes a Smart Object and is hidden. *(Implemented as `convertOtherLayersToSmartObjectsAndHide()` in `Selection.jsx`.)*
3. **Select the Selection Method** — choose one of:
   - Select Subject
   - OL (selection taken from a channel)
4. **If "Select Subject" is chosen** — run `Select > Subject` to generate the selection, then refine it with **Select and Mask**: Refine Mode Color Aware (left at the dialog's last-used setting — no Action Manager key), Radius 0 px with Smart Radius on, Smooth 15, Feather 0.5 px, Contrast 10%, Shift Edge -5%, output to Selection. *(Implemented as `selectSubjectFeathered()` in `Selection.jsx`: `selectSubject()` (Action Manager event `autoCutout`) followed by `applySelectAndMask()` (event `smartBrushWorkspace`, keys prefixed `smartBrush*`, captured from this install), with values from `Config.SELECT_AND_MASK`. If Select and Mask fails, the error is logged, Select Subject is re-run if the selection was lost, and a plain `featherSelection()` (`Config.SELECTION_FEATHER_PX`, 0.5 px) is applied instead — non-blocking.)*
5. **Apply the Selection to "Layer 0."** *(Implemented as `applySelectionAsLayerMask()` in `Selection.jsx`: Add Layer Mask > Reveal Selection.)*
6. **Trim the Image** — `Image > Trim`. *(Implemented as `trimToTransparency()` in `ImageProcessing.jsx`: `doc.trim(TrimType.TRANSPARENT, ...)` on all four edges.)*
7. Read the CSV row for the selected category/subcategory and apply the exact image size using the specified margins (Top/Bottom/Left/Right). Use proportional transformation to match margins on either the top/bottom or left/right sides. Set canvas fit to the target image size plus margins. *(Implemented as `fitImageToCanvasWithMargins()` in `ImageProcessing.jsx`: scale-to-fit inside the canvas-minus-margins content box via `resizeImage`.)*
8. Align all layers, channels, and paths per the CSV's alignment values. *(Implemented in the same function: the axis the subject's own aspect ratio fills exactly gets both of its CSV margins honored exactly; on the other ("slack") axis, the margin on the side named by the alignment column is still honored exactly, and any left-over slack goes entirely to the opposite side (or is split evenly for "Center"). This is done via `Utils.resizeCanvasWithAlignment()` anchored top-left (a neutral reference point), followed by an explicit `layer.translate()` (values wrapped in `UnitValue(px, "px")` — a bare number is interpreted using the ambient ruler-unit preference, not always pixels, and was found to occasionally push the whole layer off-canvas when that preference wasn't pixels) of every layer to the computed final position — not a single resizeCanvas anchor, because the 9-point anchor system can only express "flush to this edge" (0 margin there), which was found to violate the CSV's specified margin on the aligned side entirely. Uses a raw Action Manager "Canvas Size" call rather than `doc.resizeCanvas()`, since that DOM method requires an `AnchorPosition` enum value found to be missing/broken as a global in at least one production Photoshop environment — surfacing as an opaque "Invalid enumeration value" error. Every `AnchorPosition` reference in the library (`CropRequirement.jsx`'s margin/aspect-ratio canvas resizes, `Shadow.jsx`'s reflection rotate/flip) was removed for the same reason.)*
9. Delete the layer mask, then `Layer > New > Background from Layer`. *(Implemented as `deleteMaskAndCreateBackground()` in `ImageProcessing.jsx`: Action Manager delete of Layer 0's mask channel, then the `newBackground` ScriptListener event.)*
10. Add guides for the margins. *(Implemented as `addMarginGuides()` in `ImageProcessing.jsx`: clears prior guides, then adds one guide per non-zero margin at the corresponding edge offset. Leaves `app.preferences.rulerUnits` set to `Units.INCHES` afterward — deliberately not restored to whatever the operator's Photoshop had before, since that was reverting the Image Size dialog's resolution display to pixels/cm after every run; pixels/inch is the e-commerce industry standard this team expects.)*
10.5. **Final_Structure** — build the delivered layer structure on top of the Background layer from Step 9: duplicate Background as **Image**, run Select Subject and refine it with Select and Mask (same `Config.SELECT_AND_MASK` settings as Step 4; plain 0.5 px feather fallback), apply the resulting selection as Image's layer mask, then add a white (#FFFFFF) Solid Color fill layer between Image and Background. Final stacking order, top to bottom: `Image` (masked subject) → `White Background` (Solid Color fill layer) → `Background` (untouched original photo, kept for reference). *(Implemented as `createFinalImageStructure()` + `addWhiteFillLayer()` in `ImageProcessing.jsx`, using `selectSubjectFeathered()` (or the OL channel, see 4.9) before `applySelectionAsLayerMask()`.
    **This Action Manager call was broken and is now fixed with a confirmed-correct recipe**, obtained from a real batchPlay capture (UXP) of this exact Photoshop install, not guesswork:
    - **Solid Color fill layer**: `addWhiteFillLayer()` now calls `ColorCorrection.jsx`'s `makeSolidColorFillLayer()` first, using the real class names (`contentLayer`/`solidColorLayer`/`RGBColor`, with the green channel's real key being `grain`, not `green`) rather than the earlier guessed `CtnL`/`SoCo` that failed with "The command 'Make' is not currently available" — and falls back to the earlier plain filled-pixel-layer approach (`artLayers.add()` + `SolidColor` + `selection.fill()`) if that still throws.)*
10.55. **Retouching layer + color-correction adjustment layers** — a plain, empty pixel layer named `Retouching` is added directly above `Image` right after Final_Structure, for clone-stamp/heal-brush retouching (Sample: All Layers). Then, for every category (not just Onfigure), the adjustment layers are built directly above `Retouching` as **plain layers — there is no "CC" folder** (removed by the operator's decision). Top-to-bottom: `B&W_50%` (Hue/Saturation, Saturation -50) → `Grey_40%` (Hue/Saturation, Saturation -40) → `Lighten` (Curves, point at 192→204) → `Darken` (Curves, point at 192→178) → a hidden `Threshold 1` (Threshold, level 255) just above `Retouching`. Each of the four visible adjustments has its own mask inverted to solid black, so none has any visible effect until an operator paints white on the mask where a local correction is needed (the standard dodge & burn / spot-correction technique). *(Implemented as `addRetouchingLayer()` in `ImageProcessing.jsx` + `ColorCorrection.jsx`'s `buildColorCorrectionLayers()`, orchestrated by `runColorCorrection()`, called from `processImage()` right after `createFinalImageStructure()`. Every adjustment is created via `Mk `/`setd` with the real class names from a batchPlay (UXP) capture of this exact Photoshop install — `adjustmentLayer`, `curves`, `hueSaturation`, `thresholdClassEvent`, `hueSatAdjustmentV2`/`curvesAdjustment` — using direct `putClass` on the "new object" keys (not wrapped in an ActionReference), as documented for this install in `applySelectionAsLayerMask()`. Earlier guessed class IDs (`AdjL`/`Crvs`/`HStr`/`SlcC`) all failed with "The command 'Make' is not currently available", and a stand-in approach that played an operator-recorded `.atn` Action was dropped. The mask inversion is `Image > Adjustments > Invert` on each new layer's default white mask rather than a separate "Hide All" mask. Built bottom-up — each layer created with `doc.activeLayer` set to the previous one — so the order falls out naturally with no reordering or grouping step.)*
    **Status (verified from the log, not assumed):** scripted adjustment-layer creation has logged zero successes — every `Mk ` fails with "The command 'Make' is not currently available", with both the wrapped-reference and direct-`putClass` descriptor forms, so the cause is Photoshop's state at that moment, not the descriptor. `buildColorCorrectionLayers()` deselects, targets the anchor layer and selects the composite RGB channel first (this did not fix it), and logs `created N/5`. A fallback that played the operator-recorded `Adjustment Layers` Action via `app.doAction()` was tried and removed: that Action apparently also contains the Select and Mask step and rebuilds `White Background`/the `Image` mask, so it stalled waiting for the Select and Mask workspace and ended with "User cancelled the operation" plus a blocking alert on every image. Failures are now logged only and never stop the run. The operator will fix adjustment-layer creation later. The `White Background` Solid Color fill fails the same way and falls back to a plain white pixel layer.
10.55. **Standards action** — play the Photoshop Action `Standards` (set `2027_Workflow`) on the document, after the shadow option and margin guides and before grouping, with the `Retouching` layer (or `Image` if absent) made active first so the layers the action adds sit directly above `Retouching` at the top level — not inside the Shadow/Reflection group — and are then grouped and saved in the TIFF. *(Implemented as `runStandardsAction()` in `ImageProcessing.jsx`, settings in `Config.STANDARDS_ACTION`. The action file ships in the library as `SizingPanel/actions/Standards.atn`; it is loaded with `app.load()` only if the `2027_Workflow` set is not already in the Actions panel, then played with `app.doAction()`. A missing file or a failed action is logged and the operator is alerted, but the run continues and the file is still saved.)*
10.6. **Group everything except Background** — right before saving, every top-level layer other than `Background` is nested into a single group, named `<username>_DDMM` using the operator name selected in the panel's username dropdown and the current date (e.g. `John_2909`) — currently the adjustment layers, `Threshold 1`, `Retouching`, `Image`, `Shadow/Reflection`, and `White Background`, but this list is never hardcoded (see below). `Background` itself is left outside the group, at the bottom of the stack. *(Implemented as `groupNonBackgroundLayers()` + `buildTimestampedGroupName()` in `ImageProcessing.jsx`, called after `addMarginGuides()` and before `saveAsTiffToCompleted()`. Reads `doc.layers`' own current top-to-bottom order directly, rather than a fixed list of expected names — deliberate, so a future change to what gets built above `Image` doesn't also require updating this function, and every layer already sits in the correct relative position by the time this runs (each pipeline step inserts directly above whichever layer was active). Uses `doc.layerSets.add()`, not Action Manager, for the same reliability reason as Step 10.5's fill layer — but moving a LayerSet (`Shadow/Reflection`) into the new group via `.move(group, ElementPlacement.PLACEATEND)` (a LayerSet used as an INTO-style move target for another LayerSet) was found to always throw "Illegal Argument", even with `doc.activeLayer` set first. Fixed by anchoring on `Image` — always a plain ArtLayer, so always safe to seed the empty group with `PLACEATEND` — then building outward from it: anything that belongs above it chains in with `.move(sibling, ElementPlacement.PLACEBEFORE)`, and anything below chains in with `.move(sibling, ElementPlacement.PLACEAFTER)`, always relative to a specific sibling already inside the group, never as an INTO-style target for another LayerSet. Each move is wrapped in its own try/catch and logged, never aborting the save if one layer can't be repositioned.)*
11. Save and close the file into the Completed folder. *(Implemented as `saveAsTiffToCompleted()` + `closeWithoutSaving()` in `FileSaveClose.jsx`: `saveAs(..., asCopy = true)` writes the .TIF to Completed without repointing the open document at it, so the original source file's on-disk association is never touched; the doc is then closed with `SaveOptions.DONOTSAVECHANGES`.)*

### 5.2 TIFF Export Settings
- LZW compression: **None**
- Color Profile: **sRGB IEC61966-2.1**
- Embedded color profile: **Checked on**

## 6. CropRequirement.jsx — On-Figure Cropping Rules

**Scope: this entire section applies only to the Onfigure tab.** The other
category (Vendor) does not use Guide_Mode-driven cropping — `applyGuideCrop()` must
no-op for any tab other than Onfigure, so calling it unconditionally from
`ImageProcessing.jsx` is always safe.

**Reference CSV:** `ONFIGURE.csv`
**Columns:** `Main_Category, Sub_Category, Width, Width_Unit, Height, Height_Unit, Resolution, Top, Top_Unit, Bottom, Bottom_Unit, Left, Left_Unit, Right, Right_Unit, Vertical_Alignment, Horizontal_Alignment, Selection_Type, Comments, Guide_Mode`

Each Main_Category repeats across 5 canvas sizes: 800×1000, 900×1125, 1000×1250, 1200×1500, 2000×2000. All use **Select Subject** and **Bottom/Center** alignment by default.

**Crop logic is driven entirely by the `Guide_Mode` column** — never hardcoded category names — so any current or future Main_Category is handled automatically as long as its CSV row specifies a valid `Guide_Mode`.

| Guide_Mode | Guides Required | Crop Logic |
|---|---|---|
| None | 0 | Fully automatic — top/bottom boundaries come from Select Subject (+ Select and Mask), no manual guide needed |
| Top | 1 | Guide marks the top boundary; keep everything above the guide |
| Bottom | 1 | Guide marks the bottom boundary; keep everything below the guide |
| Between | 2 | Two guides mark top and bottom boundaries; keep everything between them |

**Current Main_Categories (reference):**

| Main_Category | Guide_Mode | Margins (by size: 800 / 900 / 1000 / 1200 / 2000) |
|---|---|---|
| MD_Full_0G | None | Bottom 25 / 30 / 35 / 50 / 100 |
| MD_Above_1G | Top | (blank — guide-driven) |
| MD_Below_1G | Bottom | Bottom 25 / 30 / 35 / 50 / 100 |
| MD_Between_2G | Between | (blank — guide-driven) |
| MODEL_HOODIE | None | Top and Bottom 25 / 30 / 35 / 50 / 100 |
| MODEL_DETAIL | None | (blank) |

Naming: `MD_<Mode>_<N>G` — `MD` = model, `<Mode>` = Full / Above / Below / Between, `<N>G` = number of guides the operator must place (matches `Config.GUIDE_MODE_REQUIRED_COUNT`). Preview image files use the sanitized form, e.g. `MD_ABOVE_1G__800_1000.png`.

*(Earlier versions of this sheet used `MODEL_FULL`, `MODEL_HAND`, `MODEL_KNEE`, `MODEL_WAIST`, `MODEL_HAND_TOP`, `MODEL_ABOVE`, `MODEL_BOTTOM`, `MODEL_BETWEEN` and `SWIM_*` rows. The prose below that mentions those names describes the same behaviour under the current names: former `MODEL_HAND`/`MODEL_KNEE`/`MODEL_ABOVE` rows = `MD_Above_1G`; `MODEL_HAND_TOP`/`MODEL_BETWEEN` = `MD_Between_2G`; `MODEL_WAIST`/`MODEL_BOTTOM` = `MD_Below_1G`; `MODEL_FULL` = `MD_Full_0G`.)*

Where a Bottom margin value exists in the CSV, apply it **after** the crop boundary is set (e.g., `MD_Full_0G` trims to the floor line, then adds the size-specific margin below).

### 6.1 Script Logic Requirements

1. **Read Guide_Mode** for the selected Main_Category/Sub_Category row. Never hardcode category names — all logic is driven by this column.
2. **Detect Existing Guides** — before running, detect all horizontal guides in the active document via `document.guides` (or the UXP equivalent) and count them.
3. **Validate Guide Count** against what `Guide_Mode` requires:
   - `None` → 0 guides, proceed with no validation
   - `Top`/`Bottom` → exactly 1 guide expected
   - `Between` → exactly 2 guides expected
4. **Alert on Mismatch** — if the count doesn't match, show a dynamic alert: *"This category requires [X] guide(s) for Guide_Mode: [mode]. Please add the required guide(s) before submitting."*
5. **Apply Crop Direction** once validated, using guide Y-coordinate(s):
   - `Top` → keep above the guide
   - `Bottom` → keep below the guide
   - `Between` → keep the region between both guides
   - `None` → boundaries from Select Subject (+ Select and Mask)
6. ~~Apply Margins (if present) after the crop boundary is set~~ — **superseded, see the Correction note below.** Margins are NOT applied inside `applyGuideCrop()`; `ImageProcessing.jsx`'s `fitImageToCanvasWithMargins()` (which already runs for every other tab) handles Top/Bottom/Left/Right margins and the target canvas size uniformly, including for Onfigure, right after the crop boundary from step 5 is set.
7. **Aspect Ratio Cropping (4:5 and 1:1)** — in addition to fixed canvas sizes, support cropping to 4:5 and 1:1, with horizontal centering in both cases (crop centered left-to-right on the subject regardless of original position). The vertical boundary from Guide_Mode logic stays fixed; only horizontal width adjusts to fit the target ratio.
8. **Reusable Function** — implement as one reusable function, e.g. `applyGuideCrop(doc, tabLabel, guideMode, guides[], aspectRatio, csvRow)`, so future Main_Categories work automatically as long as their CSV row specifies a valid `Guide_Mode`. The function itself checks `tabLabel` and returns immediately (no-op, success) when the active tab isn't Onfigure.

**Correction — `applyGuideCrop()` does NOT apply Top/Bottom margins itself.** An earlier version of this function extended the canvas by the CSV's Bottom/Top margin directly (step 6 as originally written above). That double-applied margins: `ImageProcessing.jsx`'s `fitImageToCanvasWithMargins()` runs right after `applyGuideCrop()` for every tab (including Onfigure) and reads Top/Bottom/Left/Right from the *same* csvRow, proportionally scaling + positioning the subject into the CSV's exact target Width/Height with exact margins — so a margin extension inside `applyGuideCrop()` too meant the margin got added twice (e.g. a 50px Bottom margin rendering as a much larger visible gap). A later attempt fixed that by skipping `fitImageToCanvasWithMargins()` for Onfigure entirely — that regressed the opposite way: canvas no longer matched the CSV's target Width/Height at all (e.g. ended up 1191×2509 instead of 1200×1500), since `applyGuideCrop()` never scales to a target size, only crops+extends.

**Current, correct division of labor:** `applyGuideCrop()`'s only remaining job is the guide-based vertical crop boundary (Top/Bottom/Between — defining "the subject region", analogous to what Select Subject + trim already establish for the other 6 tabs) plus the 4:5/1:1 aspect-ratio override. It does not touch margins, scaling, or target canvas size. `fitImageToCanvasWithMargins()` owns all of that for every row that carries real margin data.

**Pipeline position — `applyGuideCrop()` now runs FIRST, before `Selection.jsx`'s `unlockAndConvertBackgroundLayer()`.** It used to run after Select Subject + `trimToTransparency()`, on "Layer 0" once that layer had already been converted to a Smart Object (Step 1, above). That broke `Guide_Mode="Between"`/`"Top"`/`"Bottom"` cropping: a Smart Object keeps its full original embedded content even once the document canvas is cropped smaller — cropping only clips what's currently *visible*, it does not discard the Smart Object's off-canvas pixel data. When the canvas was later grown back out for margins (`fitImageToCanvasWithMargins`) and the layer translated into position, that off-canvas content (e.g. everything above a `Between` mode's top guide) fell back inside the visible canvas — the crop looked right immediately after `cropVertical()` (confirmed by direct before/after logging) but the content reappeared downstream. `ImageProcessing.jsx`'s `processImage()` now calls `applyGuideCrop()` before `unlockAndConvertBackgroundLayer()`/`convertOtherLayersToSmartObjectsAndHide()`/`applySelection()`/`trimToTransparency()` — while "Layer 0" is still a plain Background layer, which by definition cannot hold pixels outside the canvas, so there's nothing left to reappear later. `applyGuideCrop()`'s own guide detection (`countHorizontalGuides()`) runs directly on the freshly-opened document — no trim has happened yet at that point, so there's no canvas-origin-shift-vs-guide-coordinate desync to worry about either.

**Blank-margin Guide_Mode rows skip `fitImageToCanvasWithMargins()` entirely.** `MD_Above_1G` and `MD_Between_2G` (`Guide_Mode` = `Top` or `Between`) carry no Top/Bottom/Left/Right value at all in `ONFIGURE.csv` — the guide crop already is their entire intended composition. `MD_Below_1G` (`Guide_Mode="Bottom"`) are different: they DO carry a real Bottom margin value and still need the full margin/scale-to-target-canvas treatment. Running `fitImageToCanvasWithMargins()` on a blank-margin row still scaled the crop up to fill an exact target Height and padded the leftover slack as a margin (per `Vertical_Alignment`) — visibly adding unwanted blank canvas above the subject, since these rows were never meant to hit a specific target Height at all. `ImageProcessing.jsx`'s `processImage()` now calls `fitImageToTargetWidthOnly()` instead for exactly this case (`isGuideCropCategory(tabLabel) && csvRow.Guide_Mode !== Config.GUIDE_MODES.NONE` and all four margin columns blank, via `CropRequirement.jsx`'s shared `hasNoMarginData(csvRow)`) — it scales the guide-cropped subject to the CSV's target Width only, proportionally, and leaves the resulting Height exactly as-is: no canvas padding, no forced target Height.

**`trimToTransparency()` is skipped only for the same blank-margin rows that get the CSV-derived aspect-ratio width crop** (`hasNoMarginData(csvRow)` true — MD_Above_1G, MD_Between_2G). `ImageProcessing.jsx`'s `trimToTransparency()` used to run unconditionally, right after Select Subject/masking — but `trim()` shrinks the canvas to the tight bounding box of whatever the mask just revealed, which silently overrode the CSV-derived-aspect-ratio crop whenever the subject's silhouette didn't fully span every edge of it (e.g. a torso shot with the arms held close to the body, leaving backdrop visible on the sides within the cropped frame). A 4:5 crop meant to land at 1200×1500 came out 1200×1821 instead: `trim()` narrowed the width post-mask, and `fitImageToTargetWidthOnly()` then rescaled that narrower/taller result back up to the target width, stretching height out with it.

An earlier version of this fix skipped `trimToTransparency()` for *every* guide-cropped row regardless of margin data — that broke `Guide_Mode="Bottom"`/`"Top"` rows that DO carry real margin values (MD_Below_1G): those rows have no deliberate aspect-ratio width crop to protect (`applyCsvDerivedAspectRatio()` only runs for `hasNoMarginData` rows), so skipping trim left whatever blank backdrop existed at the raw photo's edges — sides, and any slop below the feet that a `Bottom` crop's "keep down to canvas bottom" boundary doesn't itself remove — inside the content box that `fitImageToCanvasWithMargins()` scales/positions, throwing off exactly where the margin landed (a 50px Bottom margin visibly misaligned from the actual feet). `Guide_Mode="None"` rows (MD_Full_0G, MODEL_HOODIE) and any row with real margin data now always run `trimToTransparency()` as before — `fitImageToCanvasWithMargins()`'s scale math needs a tight subject bounding box to work from, and none of these rows have a deliberate crop composition trim() could undo.

**Same blank-margin rows also auto-derive their crop's aspect ratio from the CSV's own Width/Height columns.** Nothing in these rows spells out "4:5" as text, but their Width/Height values always reduce to exactly 4:5 (800×1000, 900×1125, 1000×1250, 1200×1500) or 1:1 (2000×2000). Without cropping to that ratio, the guide crop kept the *full original photo width* (e.g. shoulder-to-shoulder), not just the narrower region the ratio implies. `CropRequirement.jsx`'s `applyGuideCrop()` now calls `applyCsvDerivedAspectRatio(doc, csvRow)` — a width-only crop to `csvRow.Width : csvRow.Height` — for exactly the rows `hasNoMarginData(csvRow)` is true for and only when the operator hasn't manually chosen an aspect ratio override (that always takes precedence). This runs immediately after the vertical guide crop, before `unlockAndConvertBackgroundLayer()`/Smart Object conversion — same reasoning as the vertical crop's pipeline-position fix above: cropping the plain Background layer avoids ever creating off-canvas Smart Object content on the horizontal axis too.

**Correction — the width crop centers on the subject, not the raw canvas.** The first version centered this crop on the canvas itself, via `Utils.resizeCanvasWithAlignment(doc, newWidthPx, heightPx, "center", "center")`. Since `trimToTransparency()` is skipped for these same rows, the canvas can still be much wider than the subject at this point (the full original photo width) — a canvas-centered crop then left a wide blank gap on one side (and could clip the subject on the other) whenever the subject wasn't already centered in the original photo, which live testing showed happening. Fixed by running a quick, throwaway Select Subject pass first (`executeAction(stringIDToTypeID("autoCutout"), ...)`, deselected right after reading its bounds) to find the subject's actual horizontal center, then cropping symmetrically around *that* x-coordinate via `doc.crop([...])` instead — clamped to the canvas edges so the crop rectangle never goes negative or past the original width.

## 7. Shadow.jsx — Shadow & Reflection Creation Rules

**Implementation note:** these functions run AFTER `ImageProcessing.jsx`'s `createFinalImageStructure()` (the Final_Structure step, Section 5.1 Step 10.5) — they duplicate "Image" (Final_Structure's masked duplicate of Background) while it still carries its Select Subject cutout mask, so each duplicate gets its own independent copy of that mask. The Shadow/Reflection group is kept positioned directly below "Image" — above White Background/Background, not at the very bottom of the document. Dispatched via `ImageProcessing.jsx`'s `applyShadowOption()`, called right after `createFinalImageStructure()` and before `addMarginGuides()`.

**UI note:** not part of the original Section 4 screenshot spec, but reachable from the panel via a "Shadow/Reflection:" dropdown added to the footer in `Panel.jsx` (options sourced from `Config.SHADOW_OPTIONS`, default "None" — skips this step entirely, matching all prior test runs before this control existed).

**Group Structure:** Every shadow/reflection type is created inside a group named **`Shadow/Reflection`**, placed below the product layer(s) in the layer stack. *(Implemented as `getOrCreateShadowGroup()`: finds the existing group by name or creates one via `doc.layerSets.add()`, then `group.move(doc, ElementPlacement.PLACEATEND)` to pin it at the bottom of the stack.)*

The panel offers 5 shadow/reflection options, each with its own script logic:

1. Hold Shadow
2. Hold Reflection
3. Create Reflection
4. Left Bottom Shadow
5. Bottom Shadow

### 7.1 Hold Shadow
- Duplicate the product image layer
- Delete the layer mask from the duplicate
- Place the duplicate inside the `Shadow/Reflection` group
- **Base layer only** — no Drop Shadow or other layer style applied automatically. Exists purely as an unedited duplicate for the operator to manually style later if needed. *(Implemented as `holdShadow()`: `layer.duplicate(group, ElementPlacement.INSIDE)` + `Utils.deleteLayerMask()`.)*

### 7.2 Hold Reflection
- Same steps as Hold Shadow (duplicate, delete mask, place in group)
- Additionally create one more duplicate layer in the same group to serve as the grounding shadow
- **Base layer only** — no automatic styling applied to either duplicate. *(Implemented as `holdReflection()`: both the "Reflection" and "Grounding Shadow" duplicates get `Utils.deleteLayerMask()` — otherwise Grounding Shadow would inherit the product layer's cutout mask, which isn't wanted on a base layer meant for manual shadow work.)*

### 7.3 Create Reflection
- Duplicate the product image layer
- Apply the existing layer mask to the duplicate (flatten mask into the layer)
- Rotate the duplicate 180° and flip it horizontally
- Position the flipped layer so it touches the bottom edge of the product, creating a mirrored reflection
- Additionally create one more duplicate layer in the same group to serve as the grounding shadow
- Place all resulting layers inside the `Shadow/Reflection` group
- **No automatic Drop Shadow styling** — layers are positioned/transformed only. *(Implemented as `createReflection()`: `Utils.applyLayerMask()` to flatten the mask, `layer.rotate(180, ...)` + `layer.resize(-100, 100, ...)` for the 180°-then-horizontal-flip — which nets out to a top-to-bottom mirror — then `layer.translate()` by the delta between the product layer's bottom bound and the reflection's top bound so it sits flush.)*
- **Reflection layer opacity: 30%**, set on the "Reflection" layer itself (`reflection.opacity = 30`) so the mirrored duplicate reads as a translucent reflection rather than a solid double of the product.
- **Grounding Shadow duplicate gets `Utils.deleteLayerMask()`** too — otherwise it would inherit the product layer's cutout mask, which isn't wanted on a base layer meant for manual shadow work. Its blend mode is set to **Multiply** (via `setLayerBlendMode(doc, grounding, "Mltp")`) instead of Normal.

### 7.4 Left Bottom Shadow
Apply a single Drop Shadow layer style (`Layer Styles > Blending Options > Drop Shadow`) to the shadow layer:

| Setting | Value |
|---|---|
| Blend Mode | Multiply |
| Opacity | 30% |
| Use Global Light | On |
| Angle | 35° |
| Distance | 17 px |
| Spread | 5% |
| Size | 30 px |
| Contour | Linear (default) |
| Anti-aliased | On |
| Noise | 0% |

*(Implemented as `leftBottomShadow()`, via `buildRasterizedDropShadowLayer()`: builds this as a genuinely separate, rasterized layer — duplicate the product layer, bake its mask into real pixel transparency, fill the silhouette solid black, Gaussian Blur (Spread approximated as a reduced effective blur radius), offset by angle/distance (`dx = -distance*cos(angle)`, `dy = distance*sin(angle)`), set blend mode via Action Manager (avoiding the `BlendMode` enum global) and opacity. Deliberately does NOT use Photoshop's live Drop Shadow layer style + "Layer Style > Create Layer" — the style itself applies fine, but Create Layer's Action Manager event was found unrecognized on at least one production Photoshop version (2026), with no capture tool available to find its replacement; building the shadow directly from documented, version-stable operations sidesteps that risk, at the cost of only approximating Photoshop's own algorithm (Contour/Noise are not reproduced).)*

### 7.5 Bottom Shadow
Apply two stacked Drop Shadow layer effects to the same shadow layer (Photoshop supports multiple Drop Shadow instances via "+" on the effect).

**Drop Shadow 1** ("Shadow 1" — the wider, softer ambient shadow):

| Setting | Value |
|---|---|
| Blend Mode | Multiply |
| Opacity | 20% *(tuned down from the original 70% spec value, first to 35% and then to 20%, after production testing)* |
| Use Global Light | On |
| Angle | 90° |
| Distance | 30 px |
| Spread | 5% |
| Size | 55 px |
| Contour | Linear (default) |
| Anti-aliased | On |
| Noise | 0% |

**Drop Shadow 2** ("Shadow 2" — the tight contact shadow directly under the product):

| Setting | Value |
|---|---|
| Blend Mode | Multiply |
| Opacity | 100% |
| Use Global Light | On |
| Angle | 90° |
| Distance | 2 px *(tuned down from the original 8px spec value — that full offset combined with the blur created a faded gap between the product and the shadow instead of a clean contact line; at 2px it still reads as touching, without a visible gap)* |
| Spread | 0% |
| Size | 15 px |
| Contour | Linear (default) |
| Anti-aliased | On |
| Noise | 0% |

Uses its own `blurScale: 0.2` override (vs. the shared `DROP_SHADOW_BLUR_SCALE` default of `0.4` that Shadow 1 and Left Bottom Shadow use) — at the default scale this contact shadow came out looking too soft/faint for its job. Tune `blurScale` on this specific settings object, not the shared constant, if it still isn't crisp enough.

*(Implemented as `bottomShadow()`: builds both settings as two separate `buildRasterizedDropShadowLayer()` calls — "Shadow 1" and "Shadow 2" — stacked inside the Shadow/Reflection group, rather than two Layer Style instances merged via Create Layer. See 7.4's implementation note for why.)*

**Caveat on Sections 7.4–7.5:** these two options are implemented as manually-rasterized shadow layers (duplicate/fill/blur/offset), not Photoshop's live Drop Shadow layer style, because "Layer Style > Create Layer" (needed to turn a live style into a standalone layer) failed with an unrecognized-command error on at least one production Photoshop version (2026) and no ScriptListener/batchPlay capture tool was available on that machine to find the correct event ID. The manual approach only approximates Photoshop's own Drop Shadow rendering (Spread as reduced blur radius; Contour and Noise are not reproduced at all). It also needed a tuning pass: using the CSV's "Size" value directly as the Gaussian Blur radius came out visibly over-feathered (Photoshop's Layer Style blur is tighter than an equal-radius filter blur), so `Shadow.jsx`'s `DROP_SHADOW_BLUR_SCALE` constant (currently `0.4`) scales it down — adjust that one constant if shadows still look too soft or too hard-edged, rather than touching the per-option settings. If pixel-perfect fidelity to Photoshop's native Drop Shadow becomes important later, get a batchPlay/ScriptListener capture of manually applying Drop Shadow + Create Layer on the target Photoshop version and this can be revisited.

### 7.6 Script Logic Requirements
- All 5 options must create/modify layers **exclusively** within the `Shadow/Reflection` group — never outside it.
- **Hold Shadow, Hold Reflection, and Create Reflection** produce plain, unstyled duplicate layers only — no Drop Shadow or other automatic layer style applied to any of these.
- **Left Bottom Shadow and Bottom Shadow** are the only two options where Drop Shadow layer styles are applied automatically via script, using the exact structure values above (not manually re-entered by the operator).
- For Bottom Shadow, both Drop Shadow instances must be applied as separate, stacked effects on the same layer — not merged into one.
- Layer naming convention: keep each duplicate clearly named (e.g., `Shadow`, `Reflection`, `Grounding Shadow`) inside the group for consistency across the 100+ user team.
- All layers created under any option remain inside the `Shadow/Reflection` group, so downstream steps (alignment, flattening, export) can reliably target the group as a whole.

## 8. Maintainability Architecture

To keep this maintainable across future categories and a 100+ user team, the
library folder (`SizingPanel/`) adds three files beyond the six named in
Section 2, plus a validator and version stamp:

| File | Purpose |
|---|---|
| `lib/Config.jsx` | Single source of truth for the panel version, the tab → CSV filename map (`CATEGORY_TABS`), the canonical CSV column list, and the `Guide_Mode` → required-guide-count table. No other file should hardcode a category tab name, CSV filename, or column name. |
| `lib/Utils.jsx` | Centralized `notify()` (alert + log) and `log()`/`logError()`. Every operator-facing message goes through `Utils.notify()` so wording stays consistent and every alert is captured in `SizingPanel.log` for support triage. |
| `tools/validate_csv.py` | Pre-flight schema validator, run before distributing a CSV update: checks header columns match exactly, `Guide_Mode` is a valid value, numeric fields parse, and there are no duplicate Main_Category/Sub_Category rows. A bad row would otherwise break every one of the 100+ users simultaneously, since crop logic is fully CSV-driven. |
| `csv/*.csv` | One header-templated CSV per tab (`ONFIGURE.csv`, `VENDOR.csv`), all sharing the exact column list from Section 3. |
| `README.md` | Maps every spec section to its file, and documents the add-a-category / add-a-tab workflow so the process survives beyond any one developer. |

**Practices baked into the scaffold:**

- **Version stamping** — `Config.PANEL_VERSION` is shown in the panel's credit line (Section 4.6) so a developer can tell which build a user is running from a screenshot alone. Bump it on every release.
- **Staged rollout** — because crop/margin logic is entirely CSV-driven (Section 6), a bad edit to a live CSV affects all users at once. Validate with `validate_csv.py`, then roll out to a small pilot group before the full team.
- **No cross-file leakage** — `Panel.jsx` never contains processing logic; `Shadow.jsx` never lets Drop Shadow styling leak into `Hold Shadow` / `Hold Reflection` / `Create Reflection`; `CropRequirement.jsx` never branches on a hardcoded category name. Each file's stub carries a header comment stating what it must and must not contain, so this stays enforceable in code review.
- **Git** — track `SizingPanel/` (excluding the runtime `SizingPanel.log`) in version control so CSV and script changes are diffable and revertible.

## 9. Deliverable Expectations for Claude Code

When implementing this spec, Claude Code should:

- Build the library folder exactly as specified in Section 2, with each `.jsx` file scoped to its stated responsibility only.
- Treat every CSV column name in Section 3 as the single source of truth for field names — do not invent or rename fields.
- Implement `CropRequirement.jsx`'s crop logic generically around `Guide_Mode` (Section 6), not per-category `if` branches, so new rows in the CSV work without code changes.
- Implement `Shadow.jsx`'s 5 options exactly as scoped in Section 7 — 3 unstyled, 2 auto-styled — with no cross-bleed of Drop Shadow logic into the "Hold"/"Create Reflection" paths.
- Match the Panel.jsx UI structure in Section 4 element-for-element against the attached screenshot.
- Follow the exact file-handling rules in Section 5 (save to Completed folder as .TIF, source file closes unsaved).
- Build inside the existing `SizingPanel/` scaffold (Section 8) rather than starting fresh — implement the `TODO`s in each stub file, reuse `Config.jsx` and `Utils.jsx` rather than re-declaring constants or alert logic, and keep `tools/validate_csv.py`'s column list in sync with any CSV schema change.
