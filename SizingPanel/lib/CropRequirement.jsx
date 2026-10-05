/**
 * CropRequirement.jsx
 * -----------------------------------------------------------------------
 * Responsibility: On-Figure cropping logic, driven ENTIRELY by the CSV's
 * Guide_Mode column. Never hardcode a Main_Category name here — a new
 * On-Figure category works automatically as long as its CSV row has a
 * valid Guide_Mode (Config.GUIDE_MODES).
 *
 * SCOPE: this guide-based crop pipeline applies ONLY to the "Onfigure" tab
 * (Config.GUIDE_CROP_TAB_LABEL). The other 6 categories (Vendor, Euro,
 * Cheshire, Still/Off-Figure, Marketplace, Photography) do not use
 * Guide_Mode cropping — applyGuideCrop() is a documented no-op for them.
 *
 * Spec reference: Master_Prompt.md, Section 6.
 * -----------------------------------------------------------------------
 */

#include "Config.jsx"
#include "Utils.jsx"

/**
 * True only when the active tab is the On-Figure tab. ImageProcessing.jsx
 * should still be free to call applyGuideCrop() unconditionally for every
 * tab — this guard is what makes that safe.
 */
function isGuideCropCategory(tabLabel) {
    return tabLabel === Config.GUIDE_CROP_TAB_LABEL;
}

/**
 * Detects horizontal guides in the active document and returns their
 * Y-coordinates in pixels, sorted top-to-bottom (ascending). Only
 * horizontal guides count — a horizontal guide line is what marks a
 * top/bottom crop boundary; vertical guides are ignored here.
 */
function countHorizontalGuides(doc) {
    var ys = [];
    for (var i = 0; i < doc.guides.length; i++) {
        var guide = doc.guides[i];
        if (guide.direction === Direction.HORIZONTAL) {
            ys.push(guide.coordinate.as ? guide.coordinate.as("px") : Number(guide.coordinate));
        }
    }
    ys.sort(function (a, b) { return a - b; });
    return ys;
}

function validateGuideCount(guideMode, detectedGuides) {
    var required = Config.GUIDE_MODE_REQUIRED_COUNT[guideMode];
    if (required === undefined) {
        Utils.notify("Unknown Guide_Mode: " + guideMode + ". Check the CSV row.");
        return false;
    }
    if (detectedGuides.length !== required) {
        Utils.notify(
            "This category requires " + required + " guide(s) for Guide_Mode: " +
            guideMode + ". Please add the required guide(s) before submitting."
        );
        return false;
    }
    return true;
}

/**
 * Crops the document to [0, top, doc.width, bottom] in pixels — full width,
 * only the vertical bounds change. Guides outside the new bounds are
 * discarded by Photoshop's own crop() behavior.
 */
function cropVertical(doc, topPx, bottomPx) {
    var widthPx = doc.width.as ? doc.width.as("px") : Number(doc.width);
    var beforeHeightPx = doc.height.as ? doc.height.as("px") : Number(doc.height);
    Utils.log("cropVertical: requesting bounds [left=0, top=" + topPx + ", right=" + widthPx +
        ", bottom=" + bottomPx + "] (doc height before=" + beforeHeightPx + ")");
    doc.crop([
        UnitValue(0, "px"),
        UnitValue(topPx, "px"),
        UnitValue(widthPx, "px"),
        UnitValue(bottomPx, "px")
    ]);
    var afterHeightPx = doc.height.as ? doc.height.as("px") : Number(doc.height);
    var afterWidthPx = doc.width.as ? doc.width.as("px") : Number(doc.width);
    Utils.log("cropVertical: doc size after crop = " + afterWidthPx + "x" + afterHeightPx +
        " (expected " + widthPx + "x" + (bottomPx - topPx) + ")");
}

/**
 * Adjusts only the canvas width to hit the target aspect ratio, centered
 * horizontally (adds/removes width evenly on both sides). Height — and
 * therefore the vertical boundary already set by Guide_Mode — is untouched.
 */
function applyAspectRatio(doc, aspectRatio) {
    if (!aspectRatio) {
        return;
    }
    var ratios = { "4:5": 4 / 5, "1:1": 1 };
    var ratio = ratios[aspectRatio];
    if (!ratio) {
        Utils.log("applyAspectRatio: unsupported aspect ratio '" + aspectRatio + "', skipped.");
        return;
    }
    var heightPx = doc.height.as ? doc.height.as("px") : Number(doc.height);
    var targetWidth = heightPx * ratio;
    Utils.resizeCanvasWithAlignment(targetWidth, heightPx, "center", "center");
}

/**
 * True when a CSV row's Top/Bottom/Left/Right margin columns are ALL blank —
 * the pattern seen across every Guide_Mode="Top"/"Between" row in
 * ONFIGURE.csv (MODEL_HAND, MODEL_KNEE, MODEL_HAND_TOP, SWIM_TOP,
 * SWIM_HAND_TOP). These rows carry no margin/scale-to-canvas intent at all —
 * the guide crop already is their entire composition (see
 * ImageProcessing.jsx's fitImageToTargetWidthOnly()). Guide_Mode="Bottom"
 * rows (MODEL_WAIST, SWIM_BOTTOM) are different: they DO carry a real
 * Bottom value and are excluded by this check.
 */
function hasNoMarginData(csvRow) {
    function isBlank(value) {
        return String(value || "").replace(/^\s+|\s+$/g, "") === "";
    }
    return isBlank(csvRow.Top) && isBlank(csvRow.Bottom) && isBlank(csvRow.Left) && isBlank(csvRow.Right);
}

/**
 * Crops the canvas width (centered, no scaling) to match the CSV row's own
 * Width:Height ratio — e.g. ONFIGURE.csv's blank-margin rows are always
 * 800x1000 / 900x1125 / 1000x1250 / 1200x1500 (all exactly 4:5) or 2000x2000
 * (1:1), even though nothing in the row spells out "4:5" as text. Used
 * automatically for those rows in place of an operator-chosen aspectRatio
 * override (applyAspectRatio()) — keeps only the region matching that ratio,
 * centered on the guide-cropped subject, discarding the rest (e.g. the
 * shoulders/arms outside a 4:5-cropped torso shot) rather than leaving the
 * full original photo width in the final canvas.
 */
function applyCsvDerivedAspectRatio(doc, csvRow, selectionType) {
    var targetWidth = parseFloat(csvRow.Width);
    var targetHeight = parseFloat(csvRow.Height);
    if (!targetWidth || !targetHeight) {
        return;
    }
    var ratio = targetWidth / targetHeight;
    var widthPx = doc.width.as ? doc.width.as("px") : Number(doc.width);
    var heightPx = doc.height.as ? doc.height.as("px") : Number(doc.height);
    var newWidthPx = heightPx * ratio;

    // Center on the SUBJECT's own horizontal position, not the raw canvas
    // center — trim() is skipped for these blank-margin rows, so the
    // canvas can still be much wider than the subject at this point (the
    // full original photo width). A canvas-centered crop then leaves empty
    // space on one side (and can clip the subject on the other) whenever
    // the subject isn't already centered in the original photo. A quick,
    // throwaway Select Subject pass (deselected right after) gives the
    // subject's actual bounds to center on instead.
    var centerXPx = widthPx / 2;
    try {
        if (selectionType === SELECTION_TYPE.OL_CHANNEL) {
            loadSelectionFromChannel(doc, Config.OL_CHANNEL_NAME);
        } else {
            executeAction(stringIDToTypeID("autoCutout"), undefined, DialogModes.NO);
        }
        if (Utils.hasActiveSelection(doc)) {
            var bounds = doc.selection.bounds;
            var leftBoundPx = bounds[0].as ? bounds[0].as("px") : Number(bounds[0]);
            var rightBoundPx = bounds[2].as ? bounds[2].as("px") : Number(bounds[2]);
            centerXPx = (leftBoundPx + rightBoundPx) / 2;
        }
        doc.selection.deselect();
    } catch (e) {
        Utils.logError("applyCsvDerivedAspectRatio (subject-center detection)", e);
    }

    var leftPx = centerXPx - (newWidthPx / 2);
    var rightPx = centerXPx + (newWidthPx / 2);
    if (leftPx < 0) {
        rightPx -= leftPx;
        leftPx = 0;
    }
    if (rightPx > widthPx) {
        leftPx -= (rightPx - widthPx);
        rightPx = widthPx;
    }
    leftPx = Math.max(0, leftPx);

    Utils.log("applyCsvDerivedAspectRatio: cropping width to " + newWidthPx + "x" + heightPx +
        "px (ratio " + targetWidth + ":" + targetHeight + " from CSV Width/Height), centered on subject at x=" + centerXPx + ".");
    doc.crop([UnitValue(leftPx, "px"), UnitValue(0, "px"), UnitValue(rightPx, "px"), UnitValue(heightPx, "px")]);
}

/**
 * Single reusable crop entry point — every tab's Submit flow can call this
 * unconditionally; it is only active for the On-Figure tab (see SCOPE above).
 *
 * @param {Document} doc            The active document, as freshly opened —
 *                                   runs BEFORE unlockAndConvertBackgroundLayer()
 *                                   and Select Subject/trim (Selection.jsx /
 *                                   ImageProcessing.jsx), specifically so the
 *                                   crop happens while "Layer 0" is still a
 *                                   plain Background layer, not yet a Smart
 *                                   Object (see processImage()'s comment).
 * @param {String} tabLabel         Config.CATEGORY_TABS[n].label of the active tab.
 * @param {String} guideMode        Config.GUIDE_MODES value from the CSV row.
 * @param {Array}  guides           Y-coordinates (px) from countHorizontalGuides().
 * @param {String} aspectRatio      null | "4:5" | "1:1"
 * @param {Object} csvRow           The matched CSV row (margins, alignment, Height, etc.)
 * @param {String} selectionType    Resolved SELECTION_TYPE (OL_CHANNEL or SELECT_SUBJECT) — decides
 *                                   what finds the subject's centre for the width crop.
 */
function applyGuideCrop(doc, tabLabel, guideMode, guides, aspectRatio, csvRow, selectionType) {
    if (!isGuideCropCategory(tabLabel)) {
        Utils.log("applyGuideCrop: skipped — Guide_Mode cropping only applies to " +
            Config.GUIDE_CROP_TAB_LABEL + " (active tab: " + tabLabel + ").");
        return true;
    }

    if (!validateGuideCount(guideMode, guides)) {
        return false;
    }

    var heightPx = doc.height.as ? doc.height.as("px") : Number(doc.height);

    Utils.log("applyGuideCrop: guideMode=" + guideMode + " canvasHeightPx=" + heightPx +
        " detectedGuidesPx=[" + guides.join(", ") + "]");

    switch (guideMode) {
        case Config.GUIDE_MODES.TOP:
            // Keep everything above the guide: top of canvas -> guide Y.
            cropVertical(doc, 0, guides[0]);
            break;

        case Config.GUIDE_MODES.BOTTOM:
            // Keep everything below the guide: guide Y -> bottom of canvas.
            cropVertical(doc, guides[0], heightPx);
            break;

        case Config.GUIDE_MODES.BETWEEN:
            // Keep the region between the two guides (already sorted ascending).
            cropVertical(doc, guides[0], guides[1]);
            break;

        case Config.GUIDE_MODES.NONE:
            // Boundaries already came from Select Subject + Select and Mask
            // + Trim earlier in the pipeline (Selection.jsx / ImageProcessing.jsx)
            // — no additional guide-based crop here.
            break;

        default:
            Utils.notify("Unknown Guide_Mode: " + guideMode + ". Check the CSV row.");
            return false;
    }

    // Top/Bottom margins are NOT applied here. This function's job ends at
    // establishing the guide-based vertical boundary (the "subject" region,
    // analogous to what Select Subject + trim already establish for the
    // other 6 tabs) — ImageProcessing.jsx's fitImageToCanvasWithMargins(),
    // which runs right after this for every tab including Onfigure, reads
    // the same csvRow's Top/Bottom/Left/Right and proportionally scales +
    // positions this cropped subject into the exact target canvas size with
    // exact margins. Applying margins here too used to double them up (a
    // canvas extension here, then fitImageToCanvasWithMargins scaling that
    // already-margined canvas into ANOTHER margin), and skipping
    // fitImageToCanvasWithMargins for Onfigure instead (a prior attempt at
    // fixing that) left the canvas at whatever raw size the crop produced,
    // never matching the CSV's target Width/Height at all.

    // Aspect ratio cropping: horizontal-only, centered, vertical boundary
    // from Guide_Mode above stays fixed. An operator-chosen 4:5/1:1 override
    // (aspectRatio) always wins when present. Otherwise, for a blank-margin
    // row (guideMode is Top/Bottom/Between and hasNoMarginData(csvRow)),
    // auto-derive the ratio from the CSV's own Width:Height columns — those
    // rows carry no other sizing instruction at all, so this crop-to-ratio
    // step is what actually keeps only the intended region (e.g. a 4:5
    // torso crop) rather than the full original photo width.
    if (aspectRatio) {
        applyAspectRatio(doc, aspectRatio);
    } else if (guideMode !== Config.GUIDE_MODES.NONE && hasNoMarginData(csvRow)) {
        applyCsvDerivedAspectRatio(doc, csvRow, selectionType);
    }

    return true;
}
