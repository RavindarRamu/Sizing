/**
 * ImageProcessing.jsx
 * -----------------------------------------------------------------------
 * Responsibility: orchestrates the core per-image pipeline by calling
 * Selection.jsx, CropRequirement.jsx, and FileSaveClose.jsx in order, plus
 * the core sizing math itself (trim, proportional fit-to-canvas, and
 * layer/channel/path alignment) per Section 2's "core image processing
 * operations". Does not contain selection method logic, Guide_Mode crop
 * logic, or shadow logic — those stay in their own modules so a change to
 * one doesn't risk the others.
 *
 * Spec reference: Master_Prompt.md, Sections 5–6.
 * -----------------------------------------------------------------------
 */

#include "Config.jsx"
#include "Utils.jsx"
#include "Selection.jsx"
#include "CropRequirement.jsx"
#include "Shadow.jsx"
#include "ColorCorrection.jsx"
#include "FileSaveClose.jsx"

/**
 * Image > Trim, based on transparent pixels on all four edges.
 * Master_Prompt.md Section 5.1, Step 6 — runs after the selection has been
 * applied to Layer 0, so the composite's transparent surround reflects the
 * mask from the Select Subject / OL channel selection.
 */
function trimToTransparency(doc) {
    doc.trim(TrimType.TRANSPARENT, true, true, true, true);
}

/**
 * Converts a CSV value + its unit column to pixels.
 * @param {String|Number} value
 * @param {String} unit             "px" | "in" | "cm" | "mm" | "%" (case-insensitive; blank/unrecognized treated as px)
 * @param {Number} resolutionPpi    Used for in/cm/mm conversion.
 * @param {Number} referencePx      Used for "%" — the dimension this value is a percentage of.
 */
function unitToPixels(value, unit, resolutionPpi, referencePx) {
    var num = parseFloat(value);
    if (isNaN(num) || num === 0) {
        return 0;
    }
    var u = (unit || "px").toLowerCase();
    switch (u) {
        case "px":
        case "pixel":
        case "pixels":
        case "pxls":
            return num;
        case "%":
        case "percent":
            return (num / 100) * referencePx;
        case "in":
        case "inch":
        case "inches":
            return num * resolutionPpi;
        case "cm":
            return (num / 2.54) * resolutionPpi;
        case "mm":
            return (num / 25.4) * resolutionPpi;
        default:
            Utils.log("unitToPixels: unrecognized unit '" + unit + "', treating value as px.");
            return num;
    }
}

/**
 * Master_Prompt.md Section 5.1, Steps 7–8:
 *   Step 7 — proportional transform to the CSV's target canvas size, fit
 *            inside the margins (whichever axis is tighter ends up with
 *            its margins matched exactly).
 *   Step 8 — align all layers, channels, and paths per the CSV's
 *            Vertical_Alignment / Horizontal_Alignment. resizeCanvas moves
 *            the document boundary around the existing content (every
 *            layer, channel, and path together, not a single layer), so
 *            anchoring it at the alignment point performs both the fit
 *            and the alignment in one operation.
 */
function fitImageToCanvasWithMargins(doc, csvRow) {
    var resolutionPpi = parseFloat(csvRow.Resolution) || (doc.resolution || 300);

    var targetCanvasWidthPx = unitToPixels(csvRow.Width, csvRow.Width_Unit, resolutionPpi, null);
    var targetCanvasHeightPx = unitToPixels(csvRow.Height, csvRow.Height_Unit, resolutionPpi, null);

    if (!targetCanvasWidthPx || !targetCanvasHeightPx) {
        Utils.notify("CSV row is missing a valid Width/Height for this Sub_Category — cannot fit canvas.");
        return false;
    }

    var leftPx = unitToPixels(csvRow.Left, csvRow.Left_Unit, resolutionPpi, targetCanvasWidthPx);
    var rightPx = unitToPixels(csvRow.Right, csvRow.Right_Unit, resolutionPpi, targetCanvasWidthPx);
    var topPx = unitToPixels(csvRow.Top, csvRow.Top_Unit, resolutionPpi, targetCanvasHeightPx);
    var bottomPx = unitToPixels(csvRow.Bottom, csvRow.Bottom_Unit, resolutionPpi, targetCanvasHeightPx);

    var contentWidthPx = Math.max(1, targetCanvasWidthPx - leftPx - rightPx);
    var contentHeightPx = Math.max(1, targetCanvasHeightPx - topPx - bottomPx);

    var currentWidthPx = doc.width.as ? doc.width.as("px") : Number(doc.width);
    var currentHeightPx = doc.height.as ? doc.height.as("px") : Number(doc.height);

    // Proportional transform: scale to fit inside the content box (canvas
    // minus margins) without distorting the subject.
    var scale = Math.min(contentWidthPx / currentWidthPx, contentHeightPx / currentHeightPx);

    var newWidthPx = currentWidthPx * scale;
    var newHeightPx = currentHeightPx * scale;

    // Per-axis final margins: the axis the subject's own aspect ratio fills
    // exactly (the "tight" axis) gets BOTH of its CSV margins honored
    // exactly. On the other ("slack") axis, the CSV margin on the side
    // named by the alignment column is still honored exactly, and any
    // left-over slack is added entirely to the opposite side (or split
    // evenly for "Center"). This is done via explicit translate rather
    // than a single resizeCanvas anchor, because the 9-point anchor system
    // can only express "flush to this edge" (0 margin there) — it can't
    // express "keep this side's margin exact, push slack to the other
    // side", which is what the CSV's margin columns actually mean.
    var widthSlack = Math.max(0, contentWidthPx - newWidthPx);
    var heightSlack = Math.max(0, contentHeightPx - newHeightPx);

    var hAlign = (csvRow.Horizontal_Alignment || "Center").toLowerCase();
    var finalLeftPx, finalRightPx;
    if (hAlign === "left") {
        finalLeftPx = leftPx;
        finalRightPx = rightPx + widthSlack;
    } else if (hAlign === "right") {
        finalRightPx = rightPx;
        finalLeftPx = leftPx + widthSlack;
    } else {
        finalLeftPx = leftPx + widthSlack / 2;
        finalRightPx = rightPx + widthSlack / 2;
    }

    var vAlign = (csvRow.Vertical_Alignment || "Center").toLowerCase();
    var finalTopPx, finalBottomPx;
    if (vAlign === "top") {
        finalTopPx = topPx;
        finalBottomPx = bottomPx + heightSlack;
    } else if (vAlign === "bottom") {
        finalBottomPx = bottomPx;
        finalTopPx = topPx + heightSlack;
    } else {
        finalTopPx = topPx + heightSlack / 2;
        finalBottomPx = bottomPx + heightSlack / 2;
    }

    Utils.log("fitImageToCanvasWithMargins: resizeImage to " + newWidthPx + "x" + newHeightPx +
        "px, then resizeCanvas to " + targetCanvasWidthPx + "x" + targetCanvasHeightPx +
        "px, final margins T=" + finalTopPx + " B=" + finalBottomPx + " L=" + finalLeftPx + " R=" + finalRightPx);

    try {
        // Resample method omitted from resizeImage — it's an optional
        // argument, and dropping it avoids depending on
        // ResampleMethod.BICUBIC actually being populated in this
        // Photoshop build. Photoshop falls back to its own
        // Preferences > General > Image Interpolation default.
        doc.resizeImage(
            UnitValue(newWidthPx, "px"),
            UnitValue(newHeightPx, "px"),
            resolutionPpi
        );

        // Grow the canvas to the full target size anchored top-left (a
        // neutral, deterministic reference point — content ends up at
        // (0,0)), then translate every layer to the exact final margin
        // position computed above. Uses Utils.resizeCanvasWithAlignment()
        // (raw Action Manager), not doc.resizeCanvas(), because that
        // requires an AnchorPosition enum value which was found to be
        // missing/broken as a global in at least one production Photoshop
        // environment.
        Utils.resizeCanvasWithAlignment(targetCanvasWidthPx, targetCanvasHeightPx, "top", "left");

        for (var i = 0; i < doc.layers.length; i++) {
            // Explicit UnitValue("px") — translate() interprets bare numbers
            // using the CURRENT ruler-unit preference (not always pixels),
            // unlike resizeImage/resizeCanvas above. Without this, a "150"
            // could mean 150 of whatever unit the operator's Photoshop
            // ruler happens to be set to (e.g. centimeters), pushing the
            // whole layer thousands of pixels off-canvas.
            doc.layers[i].translate(UnitValue(finalLeftPx, "px"), UnitValue(finalTopPx, "px"));
        }
    } catch (e) {
        Utils.logError("fitImageToCanvasWithMargins", e);
        Utils.notify("Fitting the image to the target canvas (" + targetCanvasWidthPx + "x" + targetCanvasHeightPx +
            "px, alignment " + csvRow.Vertical_Alignment + "/" + csvRow.Horizontal_Alignment + ") failed: " + e.message);
        return false;
    }

    return true;
}

/**
 * For Guide_Mode="Top"/"Between" On-Figure rows (Master_Prompt.md Section 6)
 * whose CSV Top/Bottom/Left/Right margins are ALL blank (MODEL_HAND,
 * MODEL_KNEE, MODEL_HAND_TOP, SWIM_TOP, SWIM_HAND_TOP) — unlike
 * Guide_Mode="Bottom" rows such as MODEL_WAIST/SWIM_BOTTOM, which DO carry
 * a real Bottom margin value and still want fitImageToCanvasWithMargins()'s
 * full margin/scale-to-target-canvas treatment. For these blank-margin
 * rows the guide crop already IS the final composition — scaling it up
 * again to fill an exact target Height and padding the leftover slack as a
 * margin (what fitImageToCanvasWithMargins() does) added unwanted blank
 * canvas above the subject. This scales the guide-cropped subject to the
 * CSV's target Width only, proportionally, and leaves height exactly as
 * the crop + scale produce it — no canvas padding, no forced target Height.
 */
function fitImageToTargetWidthOnly(doc, csvRow) {
    var resolutionPpi = parseFloat(csvRow.Resolution) || (doc.resolution || 300);
    var targetCanvasWidthPx = unitToPixels(csvRow.Width, csvRow.Width_Unit, resolutionPpi, null);

    if (!targetCanvasWidthPx) {
        Utils.notify("CSV row is missing a valid Width for this Sub_Category — cannot fit width.");
        return false;
    }

    var currentWidthPx = doc.width.as ? doc.width.as("px") : Number(doc.width);
    var currentHeightPx = doc.height.as ? doc.height.as("px") : Number(doc.height);
    var scale = targetCanvasWidthPx / currentWidthPx;
    var newHeightPx = currentHeightPx * scale;

    Utils.log("fitImageToTargetWidthOnly: resizeImage to " + targetCanvasWidthPx + "x" + newHeightPx +
        "px (width-only fit, no margin/canvas padding)");

    try {
        // Resample method omitted — see the matching note in
        // fitImageToCanvasWithMargins().
        doc.resizeImage(
            UnitValue(targetCanvasWidthPx, "px"),
            UnitValue(newHeightPx, "px"),
            resolutionPpi
        );
    } catch (e) {
        Utils.logError("fitImageToTargetWidthOnly", e);
        Utils.notify("Fitting the image to the target width (" + targetCanvasWidthPx + "px) failed: " + e.message);
        return false;
    }

    return true;
}

/**
 * Layer > New > Background From Layer. Uses the classic-DOM
 * isBackgroundLayer property (the direct inverse of the unlock step in
 * Selection.jsx's unlockAndConvertBackgroundLayer(), which sets it to
 * false) rather than the Action Manager "newBackground" event, which was
 * found to fail with an unrecognized-command error in at least one
 * production Photoshop environment. Requires the layer to have no mask,
 * which is why this always runs after Utils.deleteLayerMask().
 */
function convertLayerToBackground(doc, layer) {
    doc.activeLayer = layer;
    try {
        layer.isBackgroundLayer = true;
    } catch (e) {
        Utils.logError("convertLayerToBackground", e);
        Utils.notify("Failed to convert '" + layer.name + "' to the Background layer: " + e.message);
    }
}

/**
 * Master_Prompt.md Section 5.1, Step 9 — delete Layer 0's mask (the
 * boundary/cutout mask has already done its job by Step 8; the delivered
 * TIFF keeps the full studio background, not a cutout) then convert
 * Layer 0 to the document's Background layer.
 */
function deleteMaskAndCreateBackground(doc, selectionType) {
    var layer0 = Utils.findLayerByName(doc, "Layer 0");
    if (!layer0) {
        Utils.log("deleteMaskAndCreateBackground: 'Layer 0' not found, skipping Step 9.");
        return true;
    }
    // The OL channel doesn't follow layers when sizing translates them, but
    // Layer 0's mask does — refresh OL from it before the mask is deleted,
    // since createFinalImageStructure() masks "Image" from OL next.
    if (selectionType === SELECTION_TYPE.OL_CHANNEL &&
            !syncChannelFromLayerMask(doc, layer0, Config.OL_CHANNEL_NAME)) {
        return false;
    }
    Utils.deleteLayerMask(doc, layer0);
    convertLayerToBackground(doc, layer0);
    return true;
}

/**
 * "Final_Structure" step (per the panel's own instructional line: "runs
 * Layer Structure -> CSV sizing -> Final_Structure -> TIFF saved to
 * [path]"). Builds the delivered layer structure on top of the flattened
 * Background layer from Step 9:
 *   Image             — duplicate of Background, masked to the subject via Select Subject
 *   White Background  — plain white fill, shows through wherever Image's mask is transparent
 *   Background        — the untouched original photo (bottom, kept for reference)
 */
function createFinalImageStructure(doc, selectionType) {
    var backgroundLayer = Utils.findLayerByName(doc, "Background");
    if (!backgroundLayer) {
        Utils.log("createFinalImageStructure: 'Background' layer not found, skipping.");
        return false;
    }

    var imageLayer = backgroundLayer.duplicate(backgroundLayer, ElementPlacement.PLACEBEFORE);
    imageLayer.name = "Image";

    doc.activeLayer = imageLayer;
    if (selectionType === SELECTION_TYPE.OL_CHANNEL) {
        // The operator's hand-made OL channel is used as-is — no Select
        // Subject and no feather on top of it.
        loadSelectionFromChannel(doc, Config.OL_CHANNEL_NAME);
    } else {
        selectSubjectFeathered(doc);
    }
    Utils.log("createFinalImageStructure: source=" + selectionType +
        ", hasActiveSelection=" + Utils.hasActiveSelection(doc));

    if (!applySelectionAsLayerMask(doc, imageLayer)) {
        Utils.notify("createFinalImageStructure: could not mask 'Image' — the selection step may have failed to produce a selection.");
    }

    // Re-fetch "Background" by name rather than trusting the reference
    // captured above — layer references can go stale after duplicate/mask
    // operations (see Selection.jsx's convertOtherLayersToSmartObjectsAndHide
    // for the same lesson learned earlier in this project).
    var freshBackgroundLayer = Utils.findLayerByName(doc, "Background") || backgroundLayer;
    addWhiteFillLayer(doc, freshBackgroundLayer);
    return true;
}

/**
 * A new, empty pixel layer directly above "Image", for clone-stamp/
 * heal-brush retouching (Sample: All Layers). No mask, no Action Manager —
 * plain doc.artLayers.add(), so nothing here can hit the adjustment-layer
 * creation issue this Photoshop install has (see Master_Prompt.md Section
 * 6's color-correction history for that).
 */
function addRetouchingLayer(doc) {
    var imageLayer = Utils.findLayerByName(doc, "Image");
    if (!imageLayer) {
        Utils.log("addRetouchingLayer: 'Image' layer not found, skipping.");
        return null;
    }
    try {
        doc.activeLayer = imageLayer;
        var layer = doc.artLayers.add();
        layer.name = "Retouching";
        Utils.log("addRetouchingLayer: created empty 'Retouching' layer above 'Image'.");
        return layer;
    } catch (e) {
        Utils.logError("addRetouchingLayer", e);
        return null;
    }
}

/**
 * Builds the CC (color correction / dodge & burn) adjustment-layer stack
 * directly above "Retouching" (or "Image" if Retouching is missing), for
 * every category, not just Onfigure. See ColorCorrection.jsx's
 * buildColorCorrectionLayers() for the actual construction — this just
 * resolves the anchor layer.
 */
function runColorCorrection(doc) {
    var anchor = Utils.findLayerByName(doc, "Retouching") || Utils.findLayerByName(doc, "Image");
    if (!anchor) {
        Utils.log("runColorCorrection: no anchor layer ('Retouching'/'Image') found, skipping.");
        return;
    }
    // Scripted creation currently fails on this Photoshop install ("Make is
    // not currently available"); that is logged per layer and does not stop
    // the run, so the rest of the file still processes and saves.
    buildColorCorrectionLayers(doc, anchor);
}

/** Zero-pads a number to 2 digits for the group-name timestamp below. */
function padTwoDigits(n) {
    return n < 10 ? "0" + n : String(n);
}

/**
 * "<username>_DDMM" — e.g. "John_2909" — the delivered group name that
 * records who ran the panel and the date.
 */
function buildTimestampedGroupName(username) {
    var d = new Date();
    var dd = padTwoDigits(d.getDate());
    var mm = padTwoDigits(d.getMonth() + 1);
    return (username || "User") + "_" + dd + mm;
}

/**
 * Groups every top-level layer except "Background" into one group named
 * per buildTimestampedGroupName(), preserving their current top-to-bottom
 * order. "Background" stays outside, untouched at the bottom of the stack.
 *
 * Moving a LayerSet (Shadow/Reflection, CC) into another LayerSet with
 * `.move(group, PLACEATEND)` throws "Illegal Argument" on this Photoshop
 * install, so the group is seeded with "Image" (always a plain ArtLayer)
 * and every other member is positioned relative to an existing sibling
 * with PLACEBEFORE/PLACEAFTER instead.
 */
function groupNonBackgroundLayers(doc, username) {
    // Uses doc.layers' own current top-to-bottom order rather than a fixed
    // list of expected names — every layer already sits in the correct
    // relative position by the time this runs (each pipeline step inserts
    // directly above whichever layer was active), so preserving that
    // natural order is all that's needed here.
    var ordered = [];
    for (var i = 0; i < doc.layers.length; i++) {
        var layer = doc.layers[i];
        if (layer.name !== "Background") {
            ordered.push(layer);
        }
    }

    if (ordered.length === 0) {
        Utils.log("groupNonBackgroundLayers: nothing to group.");
        return null;
    }

    var group;
    try {
        group = doc.layerSets.add();
    } catch (e) {
        Utils.logError("groupNonBackgroundLayers (create group)", e);
        return null;
    }

    var movedCount = 0;
    function tryMove(member, relativeTo, placement) {
        try {
            doc.activeLayer = member;
            if (relativeTo) {
                member.move(relativeTo, placement);
            } else {
                member.move(group, ElementPlacement.PLACEATEND);
            }
            movedCount++;
            return true;
        } catch (e) {
            // Grouping is cosmetic (layer-panel organization only) — never
            // let one layer's failure abort the whole save.
            Utils.logError("groupNonBackgroundLayers (moving '" + member.name + "')", e);
            return false;
        }
    }

    // "Image" is always a plain ArtLayer, so it's always safe to seed the
    // (empty) group with PLACEATEND — unlike "Shadow/Reflection" (or any
    // group the "Adjustment Layers" Action creates), which are LayerSets,
    // and moving a LayerSet via PLACEATEND/BEGINNING relative to ANOTHER
    // LayerSet throws "Illegal Argument" (found while grouping
    // Shadow/Reflection this way). Building outward from "Image" instead —
    // PLACEBEFORE for anything above it, PLACEAFTER for anything below
    // (Shadow/Reflection, White Background) — only ever moves a layer
    // relative to a specific sibling already inside the group, never as an
    // INTO-style target for another LayerSet.
    var anchorIndex = 0;
    for (var a = 0; a < ordered.length; a++) {
        if (ordered[a].name === "Image") {
            anchorIndex = a;
            break;
        }
    }

    tryMove(ordered[anchorIndex], null, null);

    var lastAbove = ordered[anchorIndex];
    for (var before = anchorIndex - 1; before >= 0; before--) {
        if (tryMove(ordered[before], lastAbove, ElementPlacement.PLACEBEFORE)) {
            lastAbove = ordered[before];
        }
    }

    var lastBelow = ordered[anchorIndex];
    for (var after = anchorIndex + 1; after < ordered.length; after++) {
        if (tryMove(ordered[after], lastBelow, ElementPlacement.PLACEAFTER)) {
            lastBelow = ordered[after];
        }
    }

    group.name = buildTimestampedGroupName(username);

    Utils.log("groupNonBackgroundLayers: grouped " + movedCount + "/" + ordered.length + " layer(s) into '" + group.name + "'.");
    return group;
}

/**
 * Plain white (#FFFFFF) pixel fill layer, inserted directly above
 * `belowThisLayer` (a new layer is always created directly above whichever
 * layer is currently active). Tries a real Solid Color fill layer first
 * (ColorCorrection.jsx's makeSolidColorFillLayer(), using the confirmed
 * real recipe — a class of `contentLayer`/`solidColorLayer`, not the
 * earlier guessed `CtnL`/`SoCo` that failed) and falls back to a plain
 * filled pixel layer (artLayers.add() + SolidColor + selection.fill()) if
 * that throws.
 */
function addWhiteFillLayer(doc, belowThisLayer) {
    try {
        doc.activeLayer = belowThisLayer;
        var fillLayer = makeSolidColorFillLayer(doc, "White Background", 255, 255, 255);
        fillLayer.move(belowThisLayer, ElementPlacement.PLACEBEFORE);
        return fillLayer;
    } catch (e) {
        Utils.logError("addWhiteFillLayer (Solid Color fill layer, falling back to plain pixel fill)", e);
    }

    try {
        var pixelFillLayer = doc.artLayers.add();
        pixelFillLayer.name = "White Background";
        // Explicit move rather than relying on artLayers.add() inserting
        // directly above whatever was active beforehand — that assumption
        // was found not to hold (the fill layer landed at the very top of
        // the stack instead of directly above Background).
        pixelFillLayer.move(belowThisLayer, ElementPlacement.PLACEBEFORE);

        var white = new SolidColor();
        white.rgb.red = 255;
        white.rgb.green = 255;
        white.rgb.blue = 255;

        doc.activeLayer = pixelFillLayer;
        doc.selection.selectAll();
        doc.selection.fill(white);
        doc.selection.deselect();

        return pixelFillLayer;
    } catch (e) {
        Utils.logError("addWhiteFillLayer", e);
        Utils.notify("Could not add the white background fill layer: " + e.message);
        return null;
    }
}

/**
 * Master_Prompt.md Section 5.1, Step 10 — add guides marking the final
 * margins, for the operator's visual QA of the finished canvas. Clears any
 * pre-existing guides first (operator-placed Guide_Mode crop guides are
 * consumed once the crop they defined has been applied). Ruler units are
 * forced to pixels for the duration so Guides.add() coordinates aren't
 * misinterpreted under a document set to inches/cm/etc.
 */
function addMarginGuides(doc, csvRow) {
    app.preferences.rulerUnits = Units.PIXELS;
    try {
        doc.guides.removeAll();

        var resolutionPpi = parseFloat(csvRow.Resolution) || (doc.resolution || 300);
        var widthPx = doc.width.as ? doc.width.as("px") : Number(doc.width);
        var heightPx = doc.height.as ? doc.height.as("px") : Number(doc.height);

        var leftPx = unitToPixels(csvRow.Left, csvRow.Left_Unit, resolutionPpi, widthPx);
        var rightPx = unitToPixels(csvRow.Right, csvRow.Right_Unit, resolutionPpi, widthPx);
        var topPx = unitToPixels(csvRow.Top, csvRow.Top_Unit, resolutionPpi, heightPx);
        var bottomPx = unitToPixels(csvRow.Bottom, csvRow.Bottom_Unit, resolutionPpi, heightPx);

        if (topPx > 0) {
            doc.guides.add(Direction.HORIZONTAL, topPx);
        }
        if (bottomPx > 0) {
            doc.guides.add(Direction.HORIZONTAL, heightPx - bottomPx);
        }
        if (leftPx > 0) {
            doc.guides.add(Direction.VERTICAL, leftPx);
        }
        if (rightPx > 0) {
            doc.guides.add(Direction.VERTICAL, widthPx - rightPx);
        }
    } finally {
        // Left at Inches (the e-commerce industry standard for image
        // resolution), not restored to whatever the operator's Photoshop
        // happened to have before — that was previously reverting the
        // Image Size dialog's resolution display back to pixels/cm after
        // every run.
        app.preferences.rulerUnits = Units.INCHES;
    }
}

/**
 * Dispatches to the Shadow.jsx function matching `shadowOptionLabel`
 * (one of Config.SHADOW_OPTIONS' labels — "None" or missing is a no-op).
 * Runs after createFinalImageStructure() — Shadow.jsx duplicates "Image"
 * (Final_Structure's masked product layer), not the earlier "Layer 0", and
 * positions the Shadow/Reflection group directly below "Image".
 */
function applyShadowOption(doc, shadowOptionLabel) {
    if (!shadowOptionLabel || shadowOptionLabel === "None") {
        return;
    }

    var option = null;
    for (var i = 0; i < Config.SHADOW_OPTIONS.length; i++) {
        if (Config.SHADOW_OPTIONS[i].label === shadowOptionLabel) {
            option = Config.SHADOW_OPTIONS[i];
            break;
        }
    }
    if (!option || !option.fn) {
        return;
    }

    try {
        switch (option.fn) {
            case "holdShadow": holdShadow(doc); break;
            case "holdReflection": holdReflection(doc); break;
            case "createReflection": createReflection(doc); break;
            case "leftBottomShadow": leftBottomShadow(doc); break;
            case "bottomShadow": bottomShadow(doc); break;
            default: Utils.log("applyShadowOption: unknown fn '" + option.fn + "' for label '" + shadowOptionLabel + "'");
        }
    } catch (e) {
        Utils.logError("applyShadowOption (" + shadowOptionLabel + ")", e);
        Utils.notify("Applying '" + shadowOptionLabel + "' failed: " + e.message);
    }
}

/**
 * Runs the full pipeline on a single open document.
 * @param {Document} doc
 * @param {String} tabLabel          Config.CATEGORY_TABS[n].label of the active tab
 *                                   (Guide_Mode cropping only applies to Config.GUIDE_CROP_TAB_LABEL).
 * @param {Object} csvRow            Matched row for the selected Main/Sub category.
 * @param {String} selectionSource   SELECTION_TYPE.AUTO | SELECT_SUBJECT | OL_CHANNEL — resolved per
 *                                   document by resolveSelectionType() (Auto uses the "OL" channel if present).
 * @param {String} aspectRatio       null | "4:5" | "1:1"
 * @param {String} shadowOptionLabel One of Config.SHADOW_OPTIONS' labels, or null/"None" to skip.
 */
/**
 * Edit > Convert to Profile -> Config.COLOR_PROFILE_NAME, so every image
 * ends up in the same profile whatever it was tagged with (or untagged,
 * CMYK, Gray, ...). Done via Action Manager rather than doc.convertProfile(),
 * which needs the Intent enum global (same kind of global as AnchorPosition
 * and BlendMode, found unreliable in this project). Skipped when the
 * document already has the profile. Returns false (and logs) on failure.
 */
function convertToWorkingProfile(doc) {
    var profile = Config.COLOR_PROFILE_NAME;
    try {
        if (doc.colorProfileName === profile) {
            return true;
        }
    } catch (e) {
        // Fall through and convert anyway.
    }
    try {
        var ref = new ActionReference();
        ref.putEnumerated(charIDToTypeID("Dcmn"), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
        var desc = new ActionDescriptor();
        desc.putReference(charIDToTypeID("null"), ref);
        desc.putString(charIDToTypeID("T   "), profile);
        desc.putEnumerated(charIDToTypeID("Inte"), charIDToTypeID("Inte"), charIDToTypeID("Clrm"));
        desc.putBoolean(charIDToTypeID("MpBl"), true);
        desc.putBoolean(charIDToTypeID("Dthr"), false);
        desc.putInteger(stringIDToTypeID("sdwM"), 2);
        executeAction(stringIDToTypeID("convertToProfile"), desc, DialogModes.NO);
        Utils.log("convertToWorkingProfile: " + doc.name + " -> " + profile);
        return true;
    } catch (e) {
        Utils.logError("convertToWorkingProfile (" + profile + ")", e);
        return false;
    }
}

/** True if the Actions panel already holds a set with this name. */
function actionSetIsLoaded(setName) {
    for (var i = 1; i < 500; i++) {
        try {
            var ref = new ActionReference();
            ref.putIndex(stringIDToTypeID("actionSet"), i);
            var desc = executeActionGet(ref);
            if (desc.getString(stringIDToTypeID("name")) === setName) {
                return true;
            }
        } catch (e) {
            return false; // ran past the last set
        }
    }
    return false;
}

/**
 * Plays Config.STANDARDS_ACTION on doc, with the Retouching layer active so
 * its layers land directly above Retouching: loads actions/Standards.atn first if
 * its set isn't in the Actions panel yet (so each run doesn't add a duplicate
 * set), then plays the action. Failures are logged and the operator is told,
 * but the run carries on so the file is still saved.
 */
function runStandardsAction(doc) {
    var cfg = Config.STANDARDS_ACTION;
    try {
        app.activeDocument = doc;
        if (!actionSetIsLoaded(cfg.setName)) {
            var atn = new File(cfg.file);
            if (!atn.exists) {
                Utils.log("runStandardsAction: action file not found: " + atn.fsName);
                Utils.notify("The Standards action file is missing:\n" + atn.fsName);
                return false;
            }
            app.load(atn);
        }
        // The action adds its layers above whatever layer is active. Without
        // this they landed inside the Shadow/Reflection group (the last layer
        // touched), so target "Retouching" — falling back to "Image" — to put
        // them directly above it, at the top level.
        var anchor = Utils.findLayerByName(doc, "Retouching") || Utils.findLayerByName(doc, "Image");
        if (anchor) {
            doc.activeLayer = anchor;
        } else {
            Utils.log("runStandardsAction: no 'Retouching' / 'Image' layer to anchor on; playing on the active layer.");
        }
        app.doAction(cfg.actionName, cfg.setName);
        Utils.log("runStandardsAction: played '" + cfg.actionName + "' from '" + cfg.setName + "' on " + doc.name);
        return true;
    } catch (e) {
        Utils.logError("runStandardsAction", e);
        Utils.notify("The Standards action failed on " + doc.name + ": " + e.message);
        return false;
    }
}

function processImage(doc, tabLabel, csvRow, selectionSource, aspectRatio, shadowOptionLabel, username) {
    try {
        // Source image with its alpha channel(s), as it came in — before any sizing.
        saveSourceCopyWithAlpha(doc);

        var selectionType = resolveSelectionType(doc, selectionSource);
        if (!selectionType) {
            return false;
        }
        resetDocumentState(doc);
        convertToWorkingProfile(doc);

        // Guide-based crop runs FIRST, before unlockAndConvertBackgroundLayer()
        // converts "Layer 0" to a Smart Object. A Smart Object keeps its full
        // original embedded content even after the document canvas is
        // cropped smaller — cropping only clips what's currently visible, it
        // does not discard the Smart Object's off-canvas pixel data. Later,
        // when the canvas is grown again for margins (fitImageToCanvasWithMargins),
        // that off-canvas content fell back inside the visible area — e.g. a
        // Guide_Mode="Between" crop that correctly excluded everything above
        // the top guide, only for that content to reappear after the margin
        // step. Cropping the plain (still-Background) layer here avoids the
        // problem entirely: a Background layer can't hold pixels outside the
        // canvas, so there's nothing left to reappear later. No-op for any
        // tab other than Onfigure (applyGuideCrop()'s own tabLabel check).
        var cropOk = applyGuideCrop(doc, tabLabel, csvRow.Guide_Mode, countHorizontalGuides(doc), aspectRatio, csvRow, selectionType);
        if (!cropOk) {
            return false;
        }

        unlockAndConvertBackgroundLayer(doc);
        convertOtherLayersToSmartObjectsAndHide(doc);
        var selectionOk = applySelection(doc, selectionType);
        if (!selectionOk) {
            return false;
        }

        // Skipped ONLY for the same blank-margin rows that get the
        // CSV-derived aspect-ratio width crop below (hasNoMarginData) —
        // trim() shrinks the canvas to the tight bounding box of whatever
        // the mask just revealed, which undid that deliberate aspect-ratio
        // composition whenever the subject's silhouette didn't fully span
        // every edge of it (e.g. a torso shot with arms held close to the
        // body, leaving backdrop visible on the sides) — a 4:5 crop meant
        // to land at 1200x1500 came out 1200x1821 instead.
        //
        // Guide_Mode="Bottom"/"Top" rows that DO carry real margin data
        // (MODEL_BOTTOM/MODEL_WAIST/SWIM_BOTTOM) have no such deliberate
        // width composition — applyCsvDerivedAspectRatio() only runs for
        // hasNoMarginData rows — so skipping trim() for them instead left
        // whatever blank backdrop existed at the raw photo's edges (sides,
        // and any slop below the feet that the guide crop's "keep down to
        // canvas bottom" boundary doesn't itself remove) inside the content
        // box fitImageToCanvasWithMargins() scales/positions, throwing off
        // exactly where the margin actually lands. These rows need trim()
        // to run normally, same as Guide_Mode="None" rows (MODEL_FULL,
        // MODEL_HOODIE), to get the tight subject bounding box that
        // fitImageToCanvasWithMargins()'s scale math assumes.
        if (!isGuideCropCategory(tabLabel) || csvRow.Guide_Mode === Config.GUIDE_MODES.NONE || !hasNoMarginData(csvRow)) {
            trimToTransparency(doc);
        }

        // Guide_Mode="Top"/"Between" rows (MODEL_HAND, MODEL_KNEE,
        // MODEL_HAND_TOP, SWIM_TOP, SWIM_HAND_TOP) carry no Top/Bottom/
        // Left/Right margin data at all in ONFIGURE.csv — the guide crop
        // above already IS their final composition. fitImageToCanvasWithMargins()
        // would still scale that crop up to fill an exact target Height and
        // pad the leftover slack as a margin (per Vertical_Alignment), which
        // visibly added unwanted blank canvas above the subject. Rows that
        // DO carry real margin data (e.g. Guide_Mode="Bottom" MODEL_WAIST/
        // SWIM_BOTTOM, or any Guide_Mode="None" row) keep the full
        // margin/scale-to-target-canvas treatment as before. Same
        // hasNoMarginData() check applyGuideCrop() used above to decide
        // whether to auto-crop width to the CSV's own aspect ratio.
        var fitOk;
        if (isGuideCropCategory(tabLabel) && csvRow.Guide_Mode !== Config.GUIDE_MODES.NONE && hasNoMarginData(csvRow)) {
            fitOk = fitImageToTargetWidthOnly(doc, csvRow);
        } else {
            fitOk = fitImageToCanvasWithMargins(doc, csvRow);
        }
        if (!fitOk) {
            return false;
        }

        if (!deleteMaskAndCreateBackground(doc, selectionType)) {
            return false;
        }
        createFinalImageStructure(doc, selectionType);

        // Runs after Final_Structure, keying off "Image" the same way
        // applyShadowOption() below does — a plain empty layer for
        // clone-stamp/heal-brush retouching (Sample: All Layers).
        addRetouchingLayer(doc);

        // Builds the CC (color correction / dodge & burn) stack directly —
        // for every category, not just Onfigure. See ColorCorrection.jsx.
        runColorCorrection(doc);

        // Runs after Final_Structure, not before — Shadow.jsx now keys off
        // "Image" (Final_Structure's masked duplicate), not "Layer 0", and
        // positions the Shadow/Reflection group directly below "Image".
        applyShadowOption(doc, shadowOptionLabel);

        addMarginGuides(doc, csvRow);

        // Operator's Standards action — before grouping so any layers it adds
        // land inside the <username>_DDMM group and are saved in the TIFF.
        runStandardsAction(doc);

        groupNonBackgroundLayers(doc, username);

        saveAsTiffToCompleted(doc, Config.TIFF_OPTIONS);
        closeWithoutSaving(doc);

        return true;
    } catch (e) {
        Utils.logError("processImage", e);
        Utils.notify("Processing failed: " + e.message);
        return false;
    }
}

/**
 * Batch mode: apply the same category/subcategory settings to every open
 * document, no per-file lookup (Master_Prompt.md Section 5, "Batch Processing").
 */
function processAllOpenImages(tabLabel, csvRow, selectionSource, aspectRatio, shadowOptionLabel, username) {
    for (var i = app.documents.length - 1; i >= 0; i--) {
        processImage(app.documents[i], tabLabel, csvRow, selectionSource, aspectRatio, shadowOptionLabel, username);
    }
}
