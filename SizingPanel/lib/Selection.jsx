/**
 * Selection.jsx
 * -----------------------------------------------------------------------
 * Responsibility: layer setup (Steps 1–2) and selection methods (Steps 3–5)
 * — "Select Subject" and the channel-based "OL" selection, applied to
 * "Layer 0" as a layer mask. Does not crop, resize, or touch shadows.
 *
 * Spec reference: Master_Prompt.md, Section 5.1, Steps 1–5.
 * -----------------------------------------------------------------------
 */

#include "Config.jsx"
#include "Utils.jsx"

// What the operator asks for in the panel. AUTO is resolved per document by
// resolveSelectionType() into one of the other two before anything runs.
var SELECTION_TYPE = {
    AUTO: "Auto",
    SELECT_SUBJECT: "Select Subject",
    OL_CHANNEL: "OL"
};

function getBottomLayer(doc) {
    return doc.layers[doc.layers.length - 1];
}

function isSmartObject(layer) {
    return layer.typename === "ArtLayer" && layer.kind === LayerKind.SMARTOBJECT;
}

/**
 * Layer > Smart Objects > Convert to Smart Object, on whatever layer is
 * currently active. "newPlacedLayer" is the ScriptListener event ID for
 * this command — there is no classic-DOM method for it.
 */
function convertActiveLayerToSmartObject(doc) {
    var desc = new ActionDescriptor();
    executeAction(stringIDToTypeID("newPlacedLayer"), desc, DialogModes.NO);
    return doc.activeLayer;
}

/**
 * Master_Prompt.md Section 5.1, Step 1 — unlock the background layer
 * (renamed "Layer 0" by Photoshop automatically when unlocked), or rename
 * whatever layer is at the bottom to "Layer 0" if it isn't the flagged
 * Background layer, then convert it to a Smart Object.
 */
function unlockAndConvertBackgroundLayer(doc) {
    var bottomLayer = getBottomLayer(doc);

    if (bottomLayer.isBackgroundLayer) {
        bottomLayer.isBackgroundLayer = false; // Photoshop names it "Layer 0" on unlock
    } else if (bottomLayer.name !== "Layer 0") {
        bottomLayer.name = "Layer 0";
    }

    doc.activeLayer = bottomLayer;
    if (!isSmartObject(bottomLayer)) {
        convertActiveLayerToSmartObject(doc);
    }
}

/**
 * Master_Prompt.md Section 5.1, Step 2 — every layer above the bottom
 * ("Layer 0") becomes a hidden Smart Object. Iterates by index bound
 * (0..bottomIndex-1) rather than comparing layer references, since a
 * freshly re-fetched layer wrapper isn't guaranteed to be === the one
 * fetched earlier — the bottom layer is always the last index.
 */
function convertOtherLayersToSmartObjectsAndHide(doc) {
    var bottomIndex = doc.layers.length - 1;
    for (var i = 0; i < bottomIndex; i++) {
        var layer = doc.layers[i];
        doc.activeLayer = layer;
        if (!isSmartObject(layer)) {
            layer = convertActiveLayerToSmartObject(doc);
        }
        layer.visible = false;
    }
}

/** Select > Subject ("autoCutout" is its ScriptListener event ID). */
function selectSubject() {
    executeAction(stringIDToTypeID("autoCutout"), undefined, DialogModes.NO);
}

/**
 * Select > Select and Mask, applied headlessly via Action Manager.
 *
 * CONFIRMED via a real batchPlay capture (UXP) from this exact Photoshop
 * install — the earlier guessed event name `stringIDToTypeID("selectAndMask")`
 * was simply wrong; the real event is `smartBrushWorkspace`, with keys
 * prefixed `smartBrush*` rather than the bare names ("radius", "smooth", …)
 * commonly published elsewhere for older Photoshop versions. That mismatch
 * is what made every earlier attempt fail outright with "The command
 * <unknown> is not currently available" — not a values problem.
 *
 * Defaults match the reference screenshot (Radius 3px + Smart Radius on,
 * Smooth 25, Feather 0.6px, Contrast 25%, Shift Edge -8%, output to
 * Selection). Refine Mode (Color Aware vs Object Aware) has no key in the
 * capture and is left at this dialog's own last-used setting.
 *
 * @param {Object} settings   Optional overrides: smartRadius, radiusPx,
 *                            smoothing, featherPx, contrastPct, shiftEdgePct,
 *                            decontaminate, decontaminateAmountPct.
 */
function buildSelectAndMaskDescriptor(settings) {
    var s = settings || {};
    function pick(value, fallback) {
        return value !== undefined ? value : fallback;
    }
    var pixels = charIDToTypeID("#Pxl");
    var percent = charIDToTypeID("#Prc");
    var desc = new ActionDescriptor();

    desc.putBoolean(stringIDToTypeID("smartBrushUseSmartRadius"), pick(s.smartRadius, true));
    desc.putInteger(stringIDToTypeID("smartBrushRadius"), pick(s.radiusPx, 3));
    desc.putInteger(stringIDToTypeID("smartBrushSmooth"), pick(s.smoothing, 25));
    desc.putUnitDouble(stringIDToTypeID("smartBrushFeather"), pixels, pick(s.featherPx, 0.6));
    desc.putUnitDouble(stringIDToTypeID("smartBrushContrast"), percent, pick(s.contrastPct, 25));
    desc.putUnitDouble(stringIDToTypeID("smartBrushShiftEdge"), percent, pick(s.shiftEdgePct, -1));
    desc.putBoolean(stringIDToTypeID("smartBrushDecontaminate"), pick(s.decontaminate, false));
    desc.putUnitDouble(stringIDToTypeID("smartBrushDeconAmount"), percent, pick(s.decontaminateAmountPct, 100));
    desc.putBoolean(stringIDToTypeID("smartBrushUseDeepMatte"), false);
    desc.putBoolean(stringIDToTypeID("autoTrimap"), false);
    desc.putBoolean(stringIDToTypeID("sampleAllLayers"), false);
    desc.putEnumerated(
        stringIDToTypeID("presetKind"),
        stringIDToTypeID("presetKindType"),
        stringIDToTypeID("presetKindCustom")
    );
    desc.putEnumerated(
        stringIDToTypeID("refineEdgeOutput"),
        stringIDToTypeID("refineEdgeOutput"),
        stringIDToTypeID("selectionOutputToSelection")
    );

    return desc;
}

function applySelectAndMask(doc, settings) {
    var desc = buildSelectAndMaskDescriptor(settings);

    try {
        executeAction(stringIDToTypeID("smartBrushWorkspace"), desc, DialogModes.NO);
    } catch (e) {
        // Non-blocking: Select and Mask is a refinement pass on top of
        // Select Subject's own selection. Shouldn't interrupt the operator
        // if it ever fails — especially disruptive mid-batch with "Apply
        // to all open images".
        Utils.logError("applySelectAndMask (falling back to raw Select Subject selection)", e);

        // A failed attempt can leave the document with NO active selection
        // rather than restoring the pre-refinement one (Photoshop doesn't
        // guarantee a clean rollback just because our script caught the
        // exception). Re-running Select Subject — a stable, documented
        // action — guarantees a valid selection exists before the caller
        // moves on to Step 5 (Add Layer Mask > Reveal Selection), which
        // otherwise fails with "The command 'Make' is not currently
        // available" when there's nothing selected.
        if (!Utils.hasActiveSelection(doc)) {
            try {
                selectSubject();
            } catch (e2) {
                Utils.logError("applySelectAndMask (Select Subject recovery attempt)", e2);
            }
        }
    }
}

function findChannelByName(doc, name) {
    for (var i = 0; i < doc.channels.length; i++) {
        if (doc.channels[i].name === name) {
            return doc.channels[i];
        }
    }
    return null;
}

/**
 * Turns the operator's requested selection source into the one actually
 * used for this document: SELECT_SUBJECT or OL_CHANNEL.
 *   Auto          -> OL_CHANNEL if the document has an "OL" alpha channel,
 *                    otherwise SELECT_SUBJECT (decided per document, so a
 *                    mixed "Apply to all open images" batch just works).
 *   OL_CHANNEL    -> OL_CHANNEL, or null (with an alert naming the file) if
 *                    that document has no OL channel — never silently falls
 *                    back to Select Subject when OL was explicitly chosen.
 *   SELECT_SUBJECT-> SELECT_SUBJECT, regardless of any OL channel.
 */
function resolveSelectionType(doc, requested) {
    var hasOl = !!findChannelByName(doc, Config.OL_CHANNEL_NAME);
    var resolved;
    if (requested === SELECTION_TYPE.OL_CHANNEL) {
        if (!hasOl) {
            Utils.notify(
                "'" + doc.name + "' has no '" + Config.OL_CHANNEL_NAME + "' alpha channel. " +
                "Create it first, or set Selection source to Auto / Select Subject."
            );
            return null;
        }
        resolved = SELECTION_TYPE.OL_CHANNEL;
    } else if (requested === SELECTION_TYPE.SELECT_SUBJECT) {
        resolved = SELECTION_TYPE.SELECT_SUBJECT;
    } else {
        resolved = hasOl ? SELECTION_TYPE.OL_CHANNEL : SELECTION_TYPE.SELECT_SUBJECT;
    }
    Utils.log("resolveSelectionType: requested '" + requested + "' -> using '" + resolved + "' for " + doc.name);
    return resolved;
}

/** Select > Load Selection, from the named alpha channel (Config.OL_CHANNEL_NAME). */
function loadSelectionFromChannel(doc, channelName) {
    if (!findChannelByName(doc, channelName)) {
        Utils.notify("Channel '" + channelName + "' not found — cannot load selection.");
        return false;
    }

    var desc = new ActionDescriptor();
    var destRef = new ActionReference();
    destRef.putProperty(charIDToTypeID("Chnl"), charIDToTypeID("fsel"));
    desc.putReference(charIDToTypeID("null"), destRef);
    var sourceRef = new ActionReference();
    sourceRef.putName(charIDToTypeID("Chnl"), channelName);
    desc.putReference(charIDToTypeID("T   "), sourceRef);
    executeAction(charIDToTypeID("setd"), desc, DialogModes.NO);
    return true;
}

/**
 * Re-saves the OL alpha channel from `layer`'s own layer mask.
 *
 * Why: sizing moves layers into their final position with layer.translate(),
 * and a layer's mask moves with it — but alpha channels do NOT, so after
 * fitImageToCanvasWithMargins() the OL channel is out of register with the
 * image (the final "Image" mask built from it landed in the wrong place).
 * Layer 0's mask was built from OL earlier and is always in the right spot,
 * so loading it as a selection and storing that over OL re-registers the
 * channel. Returns false (after logging) if either step fails.
 */
function syncChannelFromLayerMask(doc, layer, channelName) {
    try {
        doc.activeLayer = layer;

        var loadDesc = new ActionDescriptor();
        var selectionRef = new ActionReference();
        selectionRef.putProperty(charIDToTypeID("Chnl"), charIDToTypeID("fsel"));
        loadDesc.putReference(charIDToTypeID("null"), selectionRef);
        var maskRef = new ActionReference();
        maskRef.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("Msk "));
        loadDesc.putReference(charIDToTypeID("T   "), maskRef);
        executeAction(charIDToTypeID("setd"), loadDesc, DialogModes.NO);

        var storeDesc = new ActionDescriptor();
        var channelRef = new ActionReference();
        channelRef.putName(charIDToTypeID("Chnl"), channelName);
        storeDesc.putReference(charIDToTypeID("null"), channelRef);
        var fromSelectionRef = new ActionReference();
        fromSelectionRef.putProperty(charIDToTypeID("Chnl"), charIDToTypeID("fsel"));
        storeDesc.putReference(charIDToTypeID("T   "), fromSelectionRef);
        executeAction(charIDToTypeID("setd"), storeDesc, DialogModes.NO);

        Utils.log("syncChannelFromLayerMask: re-registered '" + channelName + "' from '" + layer.name + "' mask.");
        return true;
    } catch (e) {
        Utils.logError("syncChannelFromLayerMask", e);
        Utils.notify(
            "Could not re-align the '" + channelName + "' channel to '" + doc.name + "': " + e.message
        );
        return false;
    }
}

/**
 * Add Layer Mask > Reveal Selection, on the given layer — Master_Prompt.md
 * Section 5.1, Step 5 ("Apply the Selection to Layer 0").
 *
 * Requires an active selection — Photoshop's "Make" command for this fails
 * with "The command 'Make' is not currently available" when there's
 * nothing selected, which is an unhelpful message to trace back to "no
 * selection", so it's checked explicitly here instead.
 */
function applySelectionAsLayerMask(doc, layer) {
    if (!Utils.hasActiveSelection(doc)) {
        Utils.notify(
            "No active selection — cannot add a layer mask. " +
            "The selection step (Select Subject / OL channel) may have failed to produce one."
        );
        return false;
    }

    doc.activeLayer = layer;
    var desc = new ActionDescriptor();
    // Matches the batchPlay capture from a live Reveal-Selection-mask
    // action on this project's own Photoshop: the new object's class goes
    // directly under the "new" key (putClass), not wrapped in a reference
    // under "null" — the classic-DOM idiom published everywhere online,
    // which this Photoshop version apparently doesn't accept.
    desc.putClass(stringIDToTypeID("new"), charIDToTypeID("Chnl"));
    var maskRef = new ActionReference();
    maskRef.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("Msk "));
    desc.putReference(charIDToTypeID("At  "), maskRef);
    desc.putEnumerated(charIDToTypeID("Usng"), charIDToTypeID("UsrM"), charIDToTypeID("RvlS"));

    try {
        executeAction(charIDToTypeID("Mk  "), desc, DialogModes.NO);
        return true;
    } catch (e) {
        // Caught here, with full context, instead of letting Photoshop's
        // generic "The command 'Make' is not currently available" bubble
        // all the way up to processImage()'s outer catch — that message
        // gives no clue this step (Add Layer Mask > Reveal Selection) is
        // the one that failed.
        Utils.logError("applySelectionAsLayerMask", e);
        Utils.notify("Failed to add the layer mask (Add Layer Mask > Reveal Selection) on '" + layer.name + "': " + e.message);
        return false;
    }
}

/**
 * Master_Prompt.md Section 5.1, Steps 3–5: run the chosen selection method,
 * then apply the resulting selection to "Layer 0" as a layer mask.
 * @param {Document} doc
 * @param {String} selectionType             SELECTION_TYPE.SELECT_SUBJECT | SELECTION_TYPE.OL_CHANNEL
 * @param {Object} selectAndMaskSettings      Passed through to applySelectAndMask() — ignored for OL_CHANNEL.
 */
function applySelection(doc, selectionType, selectAndMaskSettings) {
    var layer0 = Utils.findLayerByName(doc, "Layer 0") || getBottomLayer(doc);

    if (selectionType === SELECTION_TYPE.SELECT_SUBJECT) {
        selectSubject();
        applySelectAndMask(doc, selectAndMaskSettings);
    } else if (selectionType === SELECTION_TYPE.OL_CHANNEL) {
        if (!loadSelectionFromChannel(doc, Config.OL_CHANNEL_NAME)) {
            return false;
        }
    } else {
        Utils.notify("Unknown Selection_Type: " + selectionType);
        return false;
    }

    return applySelectionAsLayerMask(doc, layer0);
}
