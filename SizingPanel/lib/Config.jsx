/**
 * Config.jsx
 * -----------------------------------------------------------------------
 * Single source of truth for panel-wide constants: version stamp, folder
 * paths, and the tab -> CSV file mapping. Nothing outside this file should
 * hardcode a category-tab name or a CSV filename — read it from here so
 * the UI, the CSV loader, and the credit line never drift out of sync.
 * -----------------------------------------------------------------------
 */

// Re-include guard: Config.jsx is pulled in from several places in the
// #include chain (directly by most files, and transitively through
// Utils.jsx/ImageProcessing.jsx). ExtendScript's #include has no built-in
// include guard, so without this the IIFE below would just re-run and
// rebuild an equivalent object every time — harmless, but wasteful.
if (typeof Config === "undefined") {

var Config = (function () {

    var PANEL_VERSION = "1.0.0";
    var DEVELOPER_CREDIT = "Script Developed by Ravindar Ramu";

    // Root folder for this library, relative to the panel's own location.
    // ImageProcessing.jsx / FileSaveClose.jsx resolve output paths from this.
    var LIBRARY_ROOT = new File($.fileName).parent.parent; // .../SizingPanel

    // Per-user writable folder for the log and the Last*.txt caches, kept out
    // of LIBRARY_ROOT so the library itself can sit on a shared / read-only
    // location (SharePoint, OneDrive, network drive) without operators
    // overwriting each other's state. Folder.userData is the OS per-user
    // application-data directory (~/Library/Application Support, %APPDATA%).
    var USER_DATA_FOLDER = new Folder(Folder.userData.fsName + "/SizingPanel");
    try {
        if (!USER_DATA_FOLDER.exists) {
            USER_DATA_FOLDER.create();
        }
    } catch (e) {
        // Non-blocking: writes to this folder are already try/caught.
    }

    var CSV_FOLDER = LIBRARY_ROOT.fsName + "/csv";
    var COMPLETED_FOLDER_NAME = "Completed";
    // Copies of source images that carry alpha channels (FileSaveClose.jsx
    // saveSourceCopyWithAlpha), written next to the source file.
    var ALPHA_FOLDER_NAME = "Alpha";

    // Panel.jsx User dropdown source — a single-column ("Username") CSV,
    // separate from the 2 category CSVs (Master_Prompt.md Section 1: "a
    // list of usernames in .csv format").
    var USERNAMES_CSV_FILE = "USERS.csv";
    var USERNAMES_CSV_PATH = CSV_FOLDER + "/" + USERNAMES_CSV_FILE;

    // Per-machine cache of the last-selected username, so the same
    // operator isn't re-selecting their own name on every panel launch.
    // Stored in USER_DATA_FOLDER (local UI state, not shared team data).
    var LAST_USER_FILE_PATH = USER_DATA_FOLDER.fsName + "/LastUser.txt";

    // Per-machine cache of the last-selected category tab, same reasoning
    // as LAST_USER_FILE_PATH — most operators work one category at a time
    // across multiple panel launches.
    var LAST_TAB_FILE_PATH = USER_DATA_FOLDER.fsName + "/LastTab.txt";

    // Panel.jsx: per-machine "key=value" lines remembering each tab's last
    // Main_Category|Sub_Category pick and the panel's last window size.
    var LAST_SESSION_FILE_PATH = USER_DATA_FOLDER.fsName + "/LastSession.txt";

    // Panel.jsx Preview box — reference photo per Main_Category+Sub_Category,
    // named "<Main_Category>__<Sub_Category>.png" (see PreviewImages/README.md).
    // PREVIEW_IMAGES_FOLDER holds full-res originals; the panel actually
    // loads from PREVIEW_IMAGES_THUMB_FOLDER (pre-resized, much faster to
    // display in the small preview box with no per-click lag).
    var PREVIEW_IMAGES_FOLDER = LIBRARY_ROOT.fsName + "/PreviewImages";
    var PREVIEW_IMAGES_THUMB_FOLDER = PREVIEW_IMAGES_FOLDER + "/previews";

    // Must match PREVIEW_TARGET_WIDTH in tools/generate_previews.py exactly.
    // That script bakes each preview's target-canvas aspect ratio (from its
    // CSV row's Width/Height) into the file at this fixed width, letterboxed
    // on white — so Panel.jsx can just display the file's own pixel
    // dimensions directly instead of re-fitting the source photo's aspect
    // ratio at display time.
    var PREVIEW_TARGET_WIDTH = 220;

    // Tab label -> CSV filename. Order here defines the tab display order.
    // Add a new category by adding one line here + one CSV file — no other
    // file needs to change (see CropRequirement.jsx Guide_Mode logic).
    var CATEGORY_TABS = [
        { label: "Onfigure",        csvFile: "ONFIGURE.csv" },
        { label: "Vendor Chrome",   csvFile: "VENDOR.csv" }
    ];

    var GUIDE_MODES = {
        NONE: "None",
        TOP: "Top",
        BOTTOM: "Bottom",
        BETWEEN: "Between"
    };

    var GUIDE_MODE_REQUIRED_COUNT = {
        "None": 0,
        "Top": 1,
        "Bottom": 1,
        "Between": 2
    };

    var TIFF_OPTIONS = {
        lzwCompression: false,
        embedColorProfile: true,
        byteOrder: "IBM" // cross-platform default; both macOS and Windows Photoshop read either order
    };

    var SHADOW_GROUP_NAME = "Shadow/Reflection";


    // Panel.jsx's Shadow/Reflection dropdown, and ImageProcessing.jsx's
    // dispatch to the matching Shadow.jsx function. "None" (fn: null) skips
    // this step entirely — the default. Add a new option here + a matching
    // case in ImageProcessing.jsx's applyShadowOption() if Shadow.jsx ever
    // gains a 6th option.
    var SHADOW_OPTIONS = [
        { label: "None", fn: null },
        { label: "Hold Shadow", fn: "holdShadow" },
        { label: "Hold Reflection", fn: "holdReflection" },
        { label: "Create Reflection", fn: "createReflection" },
        { label: "Left Bottom Shadow", fn: "leftBottomShadow" },
        { label: "Bottom Shadow", fn: "bottomShadow" }
    ];

    // Selection.jsx: the alpha channel name the "OL" Selection_Type loads
    // its selection from (Master_Prompt.md Section 5.1, Step 3 — "OL take
    // selection from channel").
    var OL_CHANNEL_NAME = "ol";

    // Select and Mask refinement applied to every Select Subject selection
    // (Color Aware refine mode is left at the dialog's last-used setting —
    // it has no Action Manager key). FEATHER_PX also serves as the plain
    // Select > Modify > Feather fallback if Select and Mask fails.
    var SELECTION_FEATHER_PX = 0.5;
    // Working RGB profile every processed image is converted to (Edit > Convert
    // to Profile) before any other step. Must match Photoshop's profile name
    // exactly.
    var COLOR_PROFILE_NAME = "sRGB IEC61966-2.1";

    // Photoshop Action played on every document after the Shadow/Reflection and
    // margin-guide steps, before layer grouping and save (ImageProcessing.jsx
    // runStandardsAction). The .atn ships inside the library so the whole
    // team runs the same version; it is loaded once if the set isn't already
    // in the Actions panel.
    var STANDARDS_ACTION = {
        file: LIBRARY_ROOT.fsName + "/actions/Standards.atn",
        setName: "2027_Workflow",
        actionName: "Standards"
    };

    var SELECT_AND_MASK = {
        smartRadius: true,
        radiusPx: 0,
        smoothing: 15,
        featherPx: SELECTION_FEATHER_PX,
        contrastPct: 10,
        shiftEdgePct: -5
    };


    // Guide_Mode-driven cropping (CropRequirement.jsx applyGuideCrop) is an
    // On-Figure-only rule set (Master_Prompt.md Section 6). Every other tab
    // skips it — read this instead of hardcoding "Onfigure" in a second file.
    var GUIDE_CROP_TAB_LABEL = CATEGORY_TABS[0].label;

    return {
        PANEL_VERSION: PANEL_VERSION,
        DEVELOPER_CREDIT: DEVELOPER_CREDIT,
        USER_DATA_FOLDER: USER_DATA_FOLDER,
        CSV_FOLDER: CSV_FOLDER,
        COMPLETED_FOLDER_NAME: COMPLETED_FOLDER_NAME,
        ALPHA_FOLDER_NAME: ALPHA_FOLDER_NAME,
        USERNAMES_CSV_PATH: USERNAMES_CSV_PATH,
        LAST_USER_FILE_PATH: LAST_USER_FILE_PATH,
        LAST_TAB_FILE_PATH: LAST_TAB_FILE_PATH,
        LAST_SESSION_FILE_PATH: LAST_SESSION_FILE_PATH,
        PREVIEW_IMAGES_THUMB_FOLDER: PREVIEW_IMAGES_THUMB_FOLDER,
        PREVIEW_TARGET_WIDTH: PREVIEW_TARGET_WIDTH,
        CATEGORY_TABS: CATEGORY_TABS,
        GUIDE_MODES: GUIDE_MODES,
        GUIDE_MODE_REQUIRED_COUNT: GUIDE_MODE_REQUIRED_COUNT,
        TIFF_OPTIONS: TIFF_OPTIONS,
        SHADOW_GROUP_NAME: SHADOW_GROUP_NAME,
        SHADOW_OPTIONS: SHADOW_OPTIONS,
        GUIDE_CROP_TAB_LABEL: GUIDE_CROP_TAB_LABEL,
        OL_CHANNEL_NAME: OL_CHANNEL_NAME,
        SELECTION_FEATHER_PX: SELECTION_FEATHER_PX,
        SELECT_AND_MASK: SELECT_AND_MASK,
        COLOR_PROFILE_NAME: COLOR_PROFILE_NAME,
        STANDARDS_ACTION: STANDARDS_ACTION
    };

})();

}
