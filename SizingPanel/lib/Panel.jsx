/**
 * Panel.jsx
 * -----------------------------------------------------------------------
 * Responsibility: UI panel logic ONLY — building and wiring the "Sizing
 * and Structure Panel" window (header, user dropdown, category tabs,
 * search bar, 3-column layout, footer controls), then handing off the
 * selected CSV row to ImageProcessing.jsx on Submit.
 *
 * Must NOT contain image processing, cropping, or shadow logic itself —
 * those stay in ImageProcessing.jsx / CropRequirement.jsx / Shadow.jsx.
 *
 * Built with classic ScriptUI (matches the rest of this library's classic
 * ExtendScript / Action Manager approach — not a UXP HTML panel).
 *
 * Spec reference: Master_Prompt.md, Section 4.
 * -----------------------------------------------------------------------
 */

#include "Config.jsx"
#include "Utils.jsx"
#include "ImageProcessing.jsx"

function loadUsernames() {
    var rows = Utils.readCsvFile(Config.USERNAMES_CSV_PATH);
    var names = [];
    for (var i = 0; i < rows.length; i++) {
        if (rows[i].Username) {
            names.push(rows[i].Username);
        }
    }
    return names;
}

/** Pre-selects the last-used username (Config.LAST_USER_FILE_PATH), if it's still in the list. */
function preselectLastUsedUsername(userDropdown) {
    var lastUser = Utils.readTextFile(Config.LAST_USER_FILE_PATH);
    if (!lastUser) {
        return;
    }
    for (var i = 0; i < userDropdown.items.length; i++) {
        if (userDropdown.items[i].text === lastUser) {
            userDropdown.selection = userDropdown.items[i];
            return;
        }
    }
}

function rememberLastUsedUsername(username) {
    Utils.writeTextFile(Config.LAST_USER_FILE_PATH, username);
}

/**
 * Returns the last-used tab's Config.CATEGORY_TABS entry
 * (Config.LAST_TAB_FILE_PATH), or the first tab if there's no cache or it no
 * longer matches a real tab.
 */
function getLastUsedTabOrDefault() {
    var lastTabLabel = Utils.readTextFile(Config.LAST_TAB_FILE_PATH);
    if (lastTabLabel) {
        for (var i = 0; i < Config.CATEGORY_TABS.length; i++) {
            if (Config.CATEGORY_TABS[i].label === lastTabLabel) {
                return Config.CATEGORY_TABS[i];
            }
        }
    }
    return Config.CATEGORY_TABS[0];
}

function rememberLastUsedTab(tabLabel) {
    Utils.writeTextFile(Config.LAST_TAB_FILE_PATH, tabLabel);
}

/** Reads Config.LAST_SESSION_FILE_PATH ("key=value" per line) into a plain object; {} if missing/unreadable. */
function readSession() {
    var map = {};
    var text = Utils.readTextFile(Config.LAST_SESSION_FILE_PATH);
    if (!text) {
        return map;
    }
    var lines = text.split(/\r\n|\r|\n/);
    for (var i = 0; i < lines.length; i++) {
        var eq = lines[i].indexOf("=");
        if (eq > 0) {
            map[lines[i].substring(0, eq)] = lines[i].substring(eq + 1);
        }
    }
    return map;
}

function writeSession(map) {
    var lines = [];
    for (var key in map) {
        if (map.hasOwnProperty(key)) {
            lines.push(key + "=" + map[key]);
        }
    }
    Utils.writeTextFile(Config.LAST_SESSION_FILE_PATH, lines.join("\n"));
}

/** Unique, first-seen-order Main_Category values, filtered by keyword across both columns (Section 4.4). */
function getFilteredMainCategories(rows, keyword) {
    var kw = (keyword || "").toLowerCase();
    var seen = {};
    var result = [];
    for (var i = 0; i < rows.length; i++) {
        var mainCategory = rows[i].Main_Category;
        if (seen[mainCategory]) {
            continue;
        }
        if (kw === "" || mainCategory.toLowerCase().indexOf(kw) !== -1 || rowHasMatchingSubCategory(rows, mainCategory, kw)) {
            seen[mainCategory] = true;
            result.push(mainCategory);
        }
    }
    return result;
}

function rowHasMatchingSubCategory(rows, mainCategory, keyword) {
    for (var i = 0; i < rows.length; i++) {
        if (rows[i].Main_Category === mainCategory && rows[i].Sub_Category.toLowerCase().indexOf(keyword) !== -1) {
            return true;
        }
    }
    return false;
}

/** Sub_Category size codes tied to the selected Main_Category, filtered by keyword (Section 4.4/4.5). */
function getFilteredSubCategories(rows, mainCategory, keyword) {
    var kw = (keyword || "").toLowerCase();
    var result = [];
    for (var i = 0; i < rows.length; i++) {
        if (rows[i].Main_Category !== mainCategory) {
            continue;
        }
        if (kw === "" || rows[i].Sub_Category.toLowerCase().indexOf(kw) !== -1 || mainCategory.toLowerCase().indexOf(kw) !== -1) {
            result.push(rows[i].Sub_Category);
        }
    }
    return result;
}

function findMatchedRow(rows, mainCategory, subCategory) {
    for (var i = 0; i < rows.length; i++) {
        if (rows[i].Main_Category === mainCategory && rows[i].Sub_Category === subCategory) {
            return rows[i];
        }
    }
    return null;
}

/**
 * Uppercases and squashes any run of non-alphanumeric characters (spaces,
 * "*", "-", "/", etc.) to a single "_", trimming leading/trailing
 * underscores. Must match sanitize_for_filename() in
 * tools/generate_previews.py exactly, so a CSV value matches its preview
 * file regardless of the exact punctuation/case used when it was typed —
 * e.g. "GENERAL-PRODUCTS" and "General_Products" both normalize the same way.
 */
function sanitizeForFilename(value) {
    var text = value.replace(/^\s+|\s+$/g, "").toUpperCase();
    text = text.replace(/[^A-Z0-9]+/g, "_");
    return text.replace(/^_+|_+$/g, "");
}

/**
 * Reads a PNG file's pixel width/height straight from its IHDR chunk
 * (bytes 16-23), without opening it as a Photoshop document. Returns null
 * for non-PNG files or anything that doesn't parse as one.
 *
 * ScriptUI's `image` control draws a bitmap at its native pixel size and
 * clips whatever doesn't fit the control's box — it does not scale to
 * fit. Knowing the real dimensions lets the panel size the display box to
 * the image's own aspect ratio instead, so nothing gets cropped.
 */
function readPngDimensions(file) {
    try {
        file.encoding = "BINARY";
        file.open("r");
        var header = file.read(24);
        file.close();
        if (header.length < 24) {
            return null;
        }
        var isPng = header.charCodeAt(0) === 0x89 && header.charAt(1) === "P" &&
            header.charAt(2) === "N" && header.charAt(3) === "G";
        if (!isPng) {
            return null;
        }
        function byteAt(str, i) { return str.charCodeAt(i) & 0xFF; }
        function uint32At(offset) {
            return ((byteAt(header, offset) << 24) | (byteAt(header, offset + 1) << 16) |
                (byteAt(header, offset + 2) << 8) | byteAt(header, offset + 3)) >>> 0;
        }
        var width = uint32At(16);
        var height = uint32At(20);
        if (!width || !height) {
            return null;
        }
        return { width: width, height: height };
    } catch (e) {
        return null;
    }
}

/** Scales {width, height} to fit inside maxWidth x maxHeight, preserving aspect ratio. */
function computeFitSize(naturalWidth, naturalHeight, maxWidth, maxHeight) {
    var scale = Math.min(maxWidth / naturalWidth, maxHeight / naturalHeight);
    return {
        width: Math.max(1, Math.round(naturalWidth * scale)),
        height: Math.max(1, Math.round(naturalHeight * scale))
    };
}

/**
 * Looks up a prepared reference photo for this Main_Category/Sub_Category
 * in PreviewImages/previews/ (Section 4.5, Column 3). This is the ONLY
 * source for the Preview box — the panel never opens, duplicates, or
 * resizes whatever document the operator has open in Photoshop. No match
 * simply means no preview for that combination.
 */
function findReferenceImage(mainCategory, subCategory) {
    var baseName = sanitizeForFilename(mainCategory) + "__" + sanitizeForFilename(subCategory);
    var extensions = ["png", "jpg", "jpeg"];
    for (var i = 0; i < extensions.length; i++) {
        var file = new File(Config.PREVIEW_IMAGES_THUMB_FOLDER + "/" + baseName + "." + extensions[i]);
        if (file.exists) {
            return file;
        }
    }
    return null;
}

/**
 * Initial window size scaled to the primary screen, so the same panel opens
 * comfortably on a 14" laptop and a 32" monitor (Mac or Windows). The
 * operator can still resize freely — every container below stretches with
 * the window rather than using fixed pixel sizes.
 */
function getInitialWindowSize(session) {
    var screenW = 1440;
    var screenH = 900;
    try {
        var screen = $.screens[0];
        for (var i = 0; i < $.screens.length; i++) {
            if ($.screens[i].primary) {
                screen = $.screens[i];
                break;
            }
        }
        screenW = screen.right - screen.left;
        screenH = screen.bottom - screen.top;
    } catch (e) {
        // Fall back to a typical laptop size if screen info isn't available.
    }
    var width = Math.max(760, Math.min(1400, Math.round(screenW * 0.62)));
    var height = Math.max(560, Math.min(1000, Math.round(screenH * 0.78)));
    height = Math.min(height, Math.max(560, screenH - 120));

    // The operator's last window size wins, as long as it still fits on
    // this screen (e.g. it was saved on a 32" monitor and this is a laptop).
    var saved = session && session.size ? session.size.split("x") : null;
    if (saved && saved.length === 2) {
        var savedW = parseInt(saved[0], 10);
        var savedH = parseInt(saved[1], 10);
        if (savedW >= 760 && savedH >= 560 && savedW <= screenW && savedH <= screenH) {
            return [savedW, savedH];
        }
    }
    return [width, height];
}

/**
 * Builds, shows, and wires up the full "Sizing and Structure Panel" window.
 * Blocks until the operator clicks Submit or Cancel; on Submit, runs the
 * pipeline (ImageProcessing.jsx) and closes the panel per Section 4.6.
 * Returns the submitted {user, tabLabel, csvRow}, or null if cancelled.
 */
function buildPanel() {
    var state = {
        rows: [],
        tabLabel: Config.CATEGORY_TABS[0].label,
        mainCategory: null,
        subCategory: null,
        matchedRow: null
    };

    var win = new Window("dialog", "Sizing and Structure Panel", undefined, { resizeable: true });
    win.orientation = "column";
    win.alignChildren = ["fill", "top"];
    win.margins = 16;
    win.spacing = 8;
    var session = readSession();
    win.preferredSize = getInitialWindowSize(session);

    // Aspect-correct size of whatever preview is currently shown; re-applied
    // on resize without touching disk (a window resize recalculates the
    // layout tree, which otherwise resets previewImage toward its
    // creation-time bounds and clips the picture).
    var lastPreviewFit = null;
    win.onResizing = win.onResize = function () {
        this.layout.resize();
        if (lastPreviewFit && previewImage.visible) {
            previewImage.size = [lastPreviewFit.width, lastPreviewFit.height];
        }
    };

    // --- 4.1 Header Section ---
    var summaryText = win.add("statictext", undefined, "Main_Category: — | Sub_Category: —");
    var instructionText = win.add("statictext", undefined,
        "Pick a category and item, check the preview, then Submit to apply it " +
        "(runs Layer Structure → CSV sizing → Final_Structure → TIFF saved to [path])",
        { multiline: true });
    instructionText.alignment = ["fill", "top"];
    instructionText.preferredSize = [560, 34];

    // --- 4.2 User Selection ---
    var userGroup = win.add("group");
    userGroup.add("statictext", undefined, "User:");
    var userDropdown = userGroup.add("dropdownlist", undefined, loadUsernames());
    userDropdown.preferredSize.width = 200;
    preselectLastUsedUsername(userDropdown);

    // --- 4.3 Category Tabs ---
    var tabPanel = win.add("tabbedpanel");
    tabPanel.alignment = ["fill", "top"];
    for (var t = 0; t < Config.CATEGORY_TABS.length; t++) {
        tabPanel.add("tab", undefined, Config.CATEGORY_TABS[t].label);
    }
    var initialTabConfig = getLastUsedTabOrDefault();
    var initialTabIndex = 0;
    for (var ti = 0; ti < Config.CATEGORY_TABS.length; ti++) {
        if (Config.CATEGORY_TABS[ti].label === initialTabConfig.label) {
            initialTabIndex = ti;
            break;
        }
    }
    tabPanel.selection = tabPanel.children[initialTabIndex];

    // --- 4.4 Search Bar ---
    var searchInput = win.add("edittext", undefined, "");
    searchInput.alignment = ["fill", "top"];

    // --- 4.5 Three-Column Layout ---
    var columns = win.add("group");
    columns.orientation = "row";
    columns.alignment = ["fill", "fill"];
    columns.alignChildren = ["fill", "fill"];
    columns.spacing = 12;

    var mainCatPanel = columns.add("panel", undefined, "Main_Category");
    mainCatPanel.orientation = "column";
    mainCatPanel.alignment = ["fill", "fill"];
    mainCatPanel.alignChildren = ["fill", "fill"];
    // No fixed bounds + alignment "fill" (with the panel as the sole child's
    // only sibling) lets the listbox grow with the window instead of
    // staying pinned at its original size — a fixed [0,0,w,h] box left it
    // showing a scrollbar even after the operator resized the panel much
    // bigger, since the list itself never grew to use the extra space.
    var mainCatList = mainCatPanel.add("listbox", undefined, []);
    mainCatList.preferredSize = [170, 170];

    var subCatPanel = columns.add("panel", undefined, "Sub_Category");
    subCatPanel.orientation = "column";
    subCatPanel.alignment = ["fill", "fill"];
    subCatPanel.alignChildren = ["fill", "fill"];
    var subCatList = subCatPanel.add("listbox", undefined, []);
    subCatList.preferredSize = [200, 170];

    var previewPanel = columns.add("panel", undefined, "Preview");
    previewPanel.orientation = "column";
    previewPanel.alignment = ["fill", "fill"];
    previewPanel.alignChildren = ["fill", "top"];
    previewPanel.preferredSize.width = 340;

    var previewCheckbox = previewPanel.add("checkbox", undefined, "Preview");
    previewCheckbox.value = true;
    // Width matches Config.PREVIEW_TARGET_WIDTH — tools/generate_previews.py
    // bakes each preview file to exactly this width, letterboxed to its CSV
    // row's own canvas aspect ratio, so the file's native pixel size is
    // already correct. PREVIEW_MAX_HEIGHT is just a display safety cap for
    // the dialog's layout, and a defensive fallback for any preview image
    // that wasn't generated by that script.
    var PREVIEW_MAX_WIDTH = Config.PREVIEW_TARGET_WIDTH;
    var PREVIEW_MAX_HEIGHT = 320;
    var previewImage = previewPanel.add("image", [0, 0, PREVIEW_MAX_WIDTH, PREVIEW_MAX_HEIGHT]);
    // Exclude from previewPanel's alignChildren:"fill" — otherwise the
    // parent stretches this control to fill the column on every layout
    // pass, overriding the aspect-correct .size computed in
    // setPreviewImageSafely() and clipping the image again. Horizontally
    // centered (not "left") so narrower letterboxed previews sit in the
    // middle of the column instead of hugging the left edge.
    previewImage.alignment = ["center", "top"];

    var selectedItemPanel = previewPanel.add("panel", undefined, "Selected Item");
    selectedItemPanel.orientation = "column";
    selectedItemPanel.alignChildren = "left";
    var canvasText = selectedItemPanel.add("statictext", undefined, "Canvas: —", { multiline: true });
    var marginsText = selectedItemPanel.add("statictext", undefined, "Margins T|B|L|R: —", { multiline: true });
    var alignText = selectedItemPanel.add("statictext", undefined, "Align V/H: —", { multiline: true });
    var resolutionText = selectedItemPanel.add("statictext", undefined, "Resolution: — ppi", { multiline: true });
    var commentsText = selectedItemPanel.add("statictext", undefined, "Comments: No comments", { multiline: true });
    // Wider than commentsText — these four are meant to stay on one line;
    // at 200px a full "Margins T|B|L|R: 100 | 100 | 50 | 100" wrapped to a
    // second line that the box's fixed height (sized for the short
    // placeholder text) then clipped. commentsText is left narrower since
    // long comments are genuinely meant to wrap across multiple lines.
    canvasText.preferredSize.width = 260;
    marginsText.preferredSize.width = 260;
    alignText.preferredSize.width = 260;
    resolutionText.preferredSize.width = 260;
    commentsText.preferredSize.width = 200;

    // --- Status line + 4.6 Footer Controls ---
    var statusText = win.add("statictext", undefined, "Selected \"\" — click Submit to apply.");
    statusText.alignment = ["fill", "top"];
    statusText.preferredSize.width = 400;

    var applyAllCheckbox = win.add("checkbox", undefined, "Apply this action to all open images");

    // Where the subject selection comes from. Auto uses the document's "OL"
    // alpha channel when it has one, otherwise Select Subject (decided per
    // document, so "Apply to all open images" handles mixed batches).
    var SELECTION_SOURCE_OPTIONS = [
        { label: "Auto (OL channel if present)", value: SELECTION_TYPE.AUTO },
        { label: "Select Subject", value: SELECTION_TYPE.SELECT_SUBJECT },
        { label: "OL channel (Alpha)", value: SELECTION_TYPE.OL_CHANNEL }
    ];
    var sourceGroup = win.add("group");
    sourceGroup.add("statictext", undefined, "Selection source:");
    var sourceLabels = [];
    var sourceSelectionIndex = 0;
    for (var ss = 0; ss < SELECTION_SOURCE_OPTIONS.length; ss++) {
        sourceLabels.push(SELECTION_SOURCE_OPTIONS[ss].label);
        if (SELECTION_SOURCE_OPTIONS[ss].value === session.source) {
            sourceSelectionIndex = ss;
        }
    }
    var sourceDropdown = sourceGroup.add("dropdownlist", undefined, sourceLabels);
    sourceDropdown.selection = sourceSelectionIndex;

    // Not part of the original Section 4 screenshot spec — added so
    // Shadow.jsx's 5 options are actually reachable from the panel.
    var shadowGroup = win.add("group");
    shadowGroup.add("statictext", undefined, "Shadow/Reflection:");
    var shadowOptionNames = [];
    for (var so = 0; so < Config.SHADOW_OPTIONS.length; so++) {
        shadowOptionNames.push(Config.SHADOW_OPTIONS[so].label);
    }
    var shadowDropdown = shadowGroup.add("dropdownlist", undefined, shadowOptionNames);
    shadowDropdown.selection = 0; // "None"

    var buttonGroup = win.add("group");
    buttonGroup.alignment = "right";
    var cancelButton = buttonGroup.add("button", undefined, "Cancel", { name: "cancel" });
    var submitButton = buttonGroup.add("button", undefined, "Submit", { name: "ok" });
    win.defaultElement = submitButton;
    win.cancelElement = cancelButton;

    var creditGroup = win.add("group");
    creditGroup.alignment = "right";
    creditGroup.add("statictext", undefined, Config.DEVELOPER_CREDIT + " — v" + Config.PANEL_VERSION);

    // --- Wiring ---

    function updateSummaryLine() {
        summaryText.text = "Main_Category: " + (state.mainCategory || "—") +
            " | Sub_Category: " + (state.subCategory || "—");
    }

    function updateSelectedItemPanel() {
        var row = state.matchedRow;
        if (!row) {
            canvasText.text = "Canvas: —";
            marginsText.text = "Margins T|B|L|R: —";
            alignText.text = "Align V/H: —";
            resolutionText.text = "Resolution: — ppi";
            commentsText.text = "Comments: No comments";
            return;
        }
        canvasText.text = "Canvas: " + row.Width + " x " + row.Height + " px";
        marginsText.text = "Margins T|B|L|R: " + row.Top + " | " + row.Bottom + " | " + row.Left + " | " + row.Right;
        alignText.text = "Align V/H: " + row.Vertical_Alignment + " | " + row.Horizontal_Alignment;
        resolutionText.text = "Resolution: " + row.Resolution + " ppi";
        commentsText.text = "Comments: " + (row.Comments && row.Comments !== "" ? row.Comments : "No comments");
        // Relayout is NOT forced here — every caller of this function calls
        // updatePreviewImage() right after it and forces one combined
        // win.layout.layout(true) once both text and image are updated, so
        // this doesn't recompute the whole window twice per selection.
    }

    // A broken or unloadable preview image must never take down the rest
    // of the panel (categories, submit, etc.) — it's a nice-to-have, not
    // load-bearing. Every path that sets previewImage.image goes through
    // this, so a failure just logs and leaves the box blank.
    function setPreviewImageSafely(imageSource) {
        try {
            if (!imageSource) {
                // NOT previewImage.image = undefined — ScriptUI's image
                // control throws "Bad argument list" if .image is ever set
                // to undefined (it only accepts a real File/resource).
                // Hiding via .visible leaves the box blank instead.
                previewImage.visible = false;
                lastPreviewFit = null;
                return;
            }

            previewImage.visible = true;
            previewImage.image = imageSource;

            // Fit the display box to the image's own aspect ratio (scaled to
            // fit PREVIEW_MAX_WIDTH x PREVIEW_MAX_HEIGHT) so the full picture
            // shows — ScriptUI's image control clips whatever overflows a
            // fixed box rather than scaling to fit it.
            var naturalSize = readPngDimensions(imageSource);
            if (naturalSize) {
                var fit = computeFitSize(naturalSize.width, naturalSize.height, PREVIEW_MAX_WIDTH, PREVIEW_MAX_HEIGHT);
                previewImage.size = [fit.width, fit.height];
                lastPreviewFit = fit;
                // Not relaid out here — see updatePreviewImage()'s callers,
                // which force one combined relayout after this returns.
            }
        } catch (e) {
            Utils.logError("setPreviewImageSafely", e);
            try {
                previewImage.visible = false;
            } catch (e2) {
                // If even that throws, there's nothing more to do here.
            }
        }
    }

    function updatePreviewImage() {
        if (!previewCheckbox.value) {
            setPreviewImageSafely(undefined);
            return;
        }

        // Only source: the prepared reference photo for this exact
        // Main_Category/Sub_Category (see PreviewImages/README.md). No
        // match just means no preview — the panel never touches whatever
        // document the operator has open.
        var referenceImage = (state.mainCategory && state.subCategory)
            ? findReferenceImage(state.mainCategory, state.subCategory)
            : null;
        setPreviewImageSafely(referenceImage);
    }

    function refreshMainCategoryList() {
        var names = getFilteredMainCategories(state.rows, searchInput.text);
        mainCatList.removeAll();
        for (var i = 0; i < names.length; i++) {
            mainCatList.add("item", names[i]);
        }
        // removeAll() drops the selection, so restore it if the selected
        // Main_Category survived the filter; otherwise clear the stale state
        // (the sub list would otherwise keep filtering a hidden category).
        if (state.mainCategory) {
            var kept = null;
            for (var j = 0; j < mainCatList.items.length; j++) {
                if (mainCatList.items[j].text === state.mainCategory) {
                    kept = mainCatList.items[j];
                    break;
                }
            }
            if (kept) {
                mainCatList.selection = kept;
            } else {
                state.mainCategory = null;
                state.subCategory = null;
                state.matchedRow = null;
            }
        }
    }

    function refreshSubCategoryList() {
        subCatList.removeAll();
        if (!state.mainCategory) {
            return;
        }
        var sizes = getFilteredSubCategories(state.rows, state.mainCategory, searchInput.text);
        for (var i = 0; i < sizes.length; i++) {
            subCatList.add("item", sizes[i]);
            if (sizes[i] === state.subCategory) {
                subCatList.selection = subCatList.items[i];
            }
        }
    }

    // True while restoreLastSelection() drives the list handlers, so they
    // skip their own win.layout.layout(true) — loadTab() does one combined
    // relayout afterwards (extra pre-show layout passes caused a hang
    // earlier in this project).
    var restoringSelection = false;

    // Re-selects this tab's last Main_Category / Sub_Category (if they still
    // exist in the CSV) by driving the same handlers a click would.
    function restoreLastSelection(tabLabel) {
        var saved = session["sel." + tabLabel];
        var bar = saved ? saved.indexOf("|") : -1;
        if (bar < 0) {
            return;
        }
        var mainName = saved.substring(0, bar);
        var subName = saved.substring(bar + 1);
        restoringSelection = true;
        try {
            var mainItem = null;
            for (var i = 0; i < mainCatList.items.length; i++) {
                if (mainCatList.items[i].text === mainName) {
                    mainItem = mainCatList.items[i];
                    break;
                }
            }
            if (!mainItem) {
                return;
            }
            mainCatList.selection = mainItem;
            mainCatList.onChange();
            for (var j = 0; j < subCatList.items.length; j++) {
                if (subCatList.items[j].text === subName) {
                    subCatList.selection = subCatList.items[j];
                    subCatList.onChange();
                    break;
                }
            }
        } catch (e) {
            Utils.logError("restoreLastSelection", e);
        } finally {
            restoringSelection = false;
        }
    }

    function loadTab(tabConfig) {
        state.tabLabel = tabConfig.label;
        state.rows = Utils.readCsvFile(Config.CSV_FOLDER + "/" + tabConfig.csvFile);
        state.mainCategory = null;
        state.subCategory = null;
        state.matchedRow = null;

        searchInput.text = "";
        refreshMainCategoryList();
        subCatList.removeAll();
        restoreLastSelection(tabConfig.label);
        updateSummaryLine();
        updateSelectedItemPanel();
        updatePreviewImage();
        win.layout.layout(true);
        statusText.text = "Selected \"" + (state.subCategory || "") + "\" — click Submit to apply.";
    }

    tabPanel.onChange = function () {
        for (var i = 0; i < tabPanel.children.length; i++) {
            if (tabPanel.children[i] === tabPanel.selection) {
                loadTab(Config.CATEGORY_TABS[i]);
                break;
            }
        }
    };

    searchInput.onChanging = function () {
        refreshMainCategoryList();
        // Exactly one Main_Category left and none selected: open it so its
        // matching Sub_Category items show without an extra click.
        if (!state.mainCategory && mainCatList.items.length === 1) {
            mainCatList.selection = mainCatList.items[0];
            mainCatList.onChange();
            return;
        }
        refreshSubCategoryList();
        updateSummaryLine();
        updateSelectedItemPanel();
        updatePreviewImage();
    };

    mainCatList.onChange = function () {
        state.mainCategory = mainCatList.selection ? mainCatList.selection.text : null;
        state.subCategory = null;
        state.matchedRow = null;
        refreshSubCategoryList();
        updateSummaryLine();
        updateSelectedItemPanel();
        updatePreviewImage();
        if (!restoringSelection) {
            win.layout.layout(true);
        }
    };

    subCatList.onChange = function () {
        state.subCategory = subCatList.selection ? subCatList.selection.text : null;
        state.matchedRow = state.subCategory ? findMatchedRow(state.rows, state.mainCategory, state.subCategory) : null;
        updateSummaryLine();
        updateSelectedItemPanel();
        updatePreviewImage();
        if (!restoringSelection) {
            win.layout.layout(true);
        }
        statusText.text = "Selected \"" + (state.subCategory || "") + "\" — click Submit to apply.";
    };

    previewCheckbox.onClick = updatePreviewImage;

    cancelButton.onClick = function () {
        win.close(0);
    };

    submitButton.onClick = function () {
        if (!userDropdown.selection) {
            Utils.notify("Please select a username.");
            return;
        }
        if (!state.matchedRow) {
            Utils.notify("Please select a Main_Category and Sub_Category before submitting.");
            return;
        }
        if (app.documents.length === 0) {
            Utils.notify("Open at least one image before clicking Submit.");
            return;
        }
        rememberLastUsedUsername(userDropdown.selection.text);
        rememberLastUsedTab(state.tabLabel);
        win.close(1);
    };

    // Initial load: last-used tab (or the first, if none cached yet), first paint.
    loadTab(initialTabConfig);

    var result = win.show();

    // Remembered whether the operator submitted or cancelled: window size,
    // plus this tab's last pick (only when a Sub_Category was chosen).
    try {
        session.size = Math.round(win.size.width) + "x" + Math.round(win.size.height);
        if (sourceDropdown.selection) {
            session.source = SELECTION_SOURCE_OPTIONS[sourceDropdown.selection.index].value;
        }
        if (state.mainCategory && state.subCategory) {
            session["sel." + state.tabLabel] = state.mainCategory + "|" + state.subCategory;
        }
        writeSession(session);
    } catch (e) {
        Utils.logError("saving panel session", e);
    }

    if (result !== 1) {
        return null; // Cancelled
    }

    var selectionSource = SELECTION_SOURCE_OPTIONS[sourceDropdown.selection.index].value;

    var shadowOptionLabel = shadowDropdown.selection ? shadowDropdown.selection.text : "None";

    // Aspect ratio cropping (4:5 / 1:1, Master_Prompt.md Section 6, point 7)
    // has no dedicated control in the Section 4 UI spec — not exposed here;
    // callers needing it should call ImageProcessing.jsx's functions directly.
    var username = userDropdown.selection.text;

    if (applyAllCheckbox.value) {
        processAllOpenImages(state.tabLabel, state.matchedRow, selectionSource, null, shadowOptionLabel, username);
    } else {
        processImage(app.activeDocument, state.tabLabel, state.matchedRow, selectionSource, null, shadowOptionLabel, username);
    }

    return {
        user: userDropdown.selection.text,
        tabLabel: state.tabLabel,
        csvRow: state.matchedRow
    };
}

/** Entry point for File > Scripts > Browse…, or #include'd and called directly. */
function runSizingPanel() {
    return buildPanel();
}

// Auto-run when launched directly (e.g. File > Scripts > Browse… on this
// file). A test harness can `#include` this file after setting
// SIZING_PANEL_SUPPRESS_AUTORUN = true to load the functions without
// launching the UI.
if (typeof SIZING_PANEL_SUPPRESS_AUTORUN === "undefined") {
    runSizingPanel();
}
