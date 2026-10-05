/**
 * ColorCorrection.jsx
 * -----------------------------------------------------------------------
 * Responsibility: builds the "CC" (color correction / dodge & burn) layer
 * group, always positioned directly above "Retouching"/"Image". Top-to-
 * bottom: `B&W_50%` (Hue/Saturation) -> `Grey_40%` (Hue/Saturation) ->
 * `Lighten` (Curves) -> `Darken` (Curves), each with its own mask inverted
 * to solid black so it has zero visible effect until an operator paints
 * white on it — the standard local dodge & burn / spot-correction
 * technique. A `Threshold 1` adjustment layer is also created (a working
 * step some workflows key off of) and left hidden, outside the group.
 *
 * Every recipe below (event names, keys, object classes) is taken directly
 * from a real batchPlay capture (UXP) recorded on this exact Photoshop
 * install — not guessed. Earlier attempts guessing plausible-looking keys
 * (e.g. `AdjL`/`Crvs`/`HStr`/`SlcC`/`CtnL`/`SoCo`) all failed identically
 * with "The command 'Make' is not currently available"; this recipe uses
 * the real class names Photoshop itself expects (`adjustmentLayer`,
 * `curves`, `hueSaturation`, `contentLayer`, `solidColorLayer`, …).
 *
 * Spec reference: Master_Prompt.md, Section 6.x.
 * -----------------------------------------------------------------------
 */

#include "Config.jsx"
#include "Utils.jsx"

/**
 * Image > Adjustments > Invert, applied to whatever's currently active —
 * right after creating an adjustment layer (with no active selection),
 * its auto-generated mask is full white; inverting it makes the mask full
 * black, so the adjustment starts with zero visible effect until an
 * operator paints white on it.
 */
function invertActiveMask() {
    executeAction(charIDToTypeID("Invr"), undefined, DialogModes.NO);
}

/** Select > (RGB composite channel) — housekeeping step after editing a mask, matches the real capture's own sequence. */
function selectRGBChannel(doc) {
    var ref = new ActionReference();
    ref.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("RGB "));
    var desc = new ActionDescriptor();
    desc.putReference(charIDToTypeID("null"), ref);
    desc.putBoolean(charIDToTypeID("MkVs"), false);
    executeAction(charIDToTypeID("slct"), desc, DialogModes.NO);
}

/**
 * Layer > New Adjustment Layer > Hue/Saturation — Master channel,
 * Saturation only (Hue/Lightness left at 0), not colorized. Direct
 * putClass on the "new object" keys ("null" / "Type"), not wrapped in an
 * ActionReference — same lesson Selection.jsx's applySelectionAsLayerMask()
 * documents for this Photoshop installation's "Mk " events.
 */
function makeHueSaturationAdjustmentLayer(doc, name, saturation) {
    try {
        var makeDesc = new ActionDescriptor();
        makeDesc.putClass(charIDToTypeID("null"), stringIDToTypeID("adjustmentLayer"));
        var usingDesc = new ActionDescriptor();
        usingDesc.putClass(charIDToTypeID("Type"), stringIDToTypeID("hueSaturation"));
        usingDesc.putBoolean(stringIDToTypeID("colorize"), false);
        makeDesc.putObject(charIDToTypeID("Usng"), stringIDToTypeID("adjustmentLayer"), usingDesc);
        executeAction(charIDToTypeID("Mk  "), makeDesc, DialogModes.NO);

        var layer = doc.activeLayer;

        var setDesc = new ActionDescriptor();
        var setRef = new ActionReference();
        setRef.putEnumerated(stringIDToTypeID("adjustmentLayer"), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
        setDesc.putReference(charIDToTypeID("null"), setRef);

        var hsDesc = new ActionDescriptor();
        var adjList = new ActionList();
        var hsAdj = new ActionDescriptor();
        hsAdj.putInteger(stringIDToTypeID("hue"), 0);
        hsAdj.putInteger(stringIDToTypeID("lightness"), 0);
        hsAdj.putInteger(stringIDToTypeID("saturation"), saturation);
        adjList.putObject(stringIDToTypeID("hueSatAdjustmentV2"), hsAdj);
        hsDesc.putList(stringIDToTypeID("adjustment"), adjList);
        setDesc.putObject(charIDToTypeID("T   "), stringIDToTypeID("hueSaturation"), hsDesc);
        executeAction(charIDToTypeID("setd"), setDesc, DialogModes.NO);

        invertActiveMask();
        selectRGBChannel(doc);
        layer.name = name;

        Utils.log("makeHueSaturationAdjustmentLayer: created '" + name + "' (Saturation=" + saturation + ").");
        return layer;
    } catch (e) {
        Utils.logError("makeHueSaturationAdjustmentLayer ('" + name + "')", e);
        return null;
    }
}

/**
 * Layer > New Adjustment Layer > Curves — a single custom point (plus the
 * fixed endpoints at (0,0) and (255,255) every curve starts with).
 */
function makeCurvesAdjustmentLayer(doc, name, inputVal, outputVal) {
    try {
        var makeDesc = new ActionDescriptor();
        makeDesc.putClass(charIDToTypeID("null"), stringIDToTypeID("adjustmentLayer"));
        var usingDesc = new ActionDescriptor();
        usingDesc.putClass(charIDToTypeID("Type"), stringIDToTypeID("curves"));
        usingDesc.putInteger(stringIDToTypeID("transferFunction"), 0);
        makeDesc.putObject(charIDToTypeID("Usng"), stringIDToTypeID("adjustmentLayer"), usingDesc);
        executeAction(charIDToTypeID("Mk  "), makeDesc, DialogModes.NO);

        var layer = doc.activeLayer;

        var setDesc = new ActionDescriptor();
        var setRef = new ActionReference();
        setRef.putEnumerated(stringIDToTypeID("adjustmentLayer"), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
        setDesc.putReference(charIDToTypeID("null"), setRef);

        var curvesDesc = new ActionDescriptor();
        var adjList = new ActionList();
        var curveAdj = new ActionDescriptor();
        var channelRef = new ActionReference();
        channelRef.putEnumerated(stringIDToTypeID("channel"), stringIDToTypeID("channel"), stringIDToTypeID("composite"));
        curveAdj.putReference(stringIDToTypeID("channel"), channelRef);

        var pointList = new ActionList();
        var p1 = new ActionDescriptor();
        p1.putDouble(stringIDToTypeID("horizontal"), 0);
        p1.putDouble(stringIDToTypeID("vertical"), 0);
        pointList.putObject(stringIDToTypeID("paint"), p1);

        var p2 = new ActionDescriptor();
        p2.putDouble(stringIDToTypeID("horizontal"), inputVal);
        p2.putDouble(stringIDToTypeID("vertical"), outputVal);
        pointList.putObject(stringIDToTypeID("paint"), p2);

        var p3 = new ActionDescriptor();
        p3.putDouble(stringIDToTypeID("horizontal"), 255);
        p3.putDouble(stringIDToTypeID("vertical"), 255);
        pointList.putObject(stringIDToTypeID("paint"), p3);

        curveAdj.putList(stringIDToTypeID("curve"), pointList);
        adjList.putObject(stringIDToTypeID("curvesAdjustment"), curveAdj);
        curvesDesc.putList(stringIDToTypeID("adjustment"), adjList);
        setDesc.putObject(charIDToTypeID("T   "), stringIDToTypeID("curves"), curvesDesc);
        executeAction(charIDToTypeID("setd"), setDesc, DialogModes.NO);

        invertActiveMask();
        selectRGBChannel(doc);
        layer.name = name;

        Utils.log("makeCurvesAdjustmentLayer: created '" + name + "' (Input=" + inputVal + ", Output=" + outputVal + ").");
        return layer;
    } catch (e) {
        Utils.logError("makeCurvesAdjustmentLayer ('" + name + "')", e);
        return null;
    }
}

/**
 * Layer > New Adjustment Layer > Threshold — a working-step layer some
 * downstream retouching relies on. Left VISIBLE=false (hidden as a layer,
 * not mask-inverted) and outside the CC group, matching the real capture's
 * own sequence.
 */
function makeThresholdAdjustmentLayer(doc, name, level) {
    try {
        var makeDesc = new ActionDescriptor();
        makeDesc.putClass(charIDToTypeID("null"), stringIDToTypeID("adjustmentLayer"));
        var usingDesc = new ActionDescriptor();
        usingDesc.putClass(charIDToTypeID("Type"), stringIDToTypeID("thresholdClassEvent"));
        usingDesc.putInteger(stringIDToTypeID("level"), 128);
        makeDesc.putObject(charIDToTypeID("Usng"), stringIDToTypeID("adjustmentLayer"), usingDesc);
        executeAction(charIDToTypeID("Mk  "), makeDesc, DialogModes.NO);

        var layer = doc.activeLayer;

        var setDesc = new ActionDescriptor();
        var setRef = new ActionReference();
        setRef.putEnumerated(stringIDToTypeID("adjustmentLayer"), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
        setDesc.putReference(charIDToTypeID("null"), setRef);
        var threshDesc = new ActionDescriptor();
        threshDesc.putInteger(stringIDToTypeID("level"), level);
        setDesc.putObject(charIDToTypeID("T   "), stringIDToTypeID("thresholdClassEvent"), threshDesc);
        executeAction(charIDToTypeID("setd"), setDesc, DialogModes.NO);

        selectRGBChannel(doc);
        layer.name = name;
        layer.visible = false;

        Utils.log("makeThresholdAdjustmentLayer: created '" + name + "' (level=" + level + "), hidden.");
        return layer;
    } catch (e) {
        Utils.logError("makeThresholdAdjustmentLayer ('" + name + "')", e);
        return null;
    }
}

/**
 * Layer > New Fill Layer > Solid Color. Direct putClass on the "new
 * object" keys, same reasoning as the adjustment-layer functions above.
 * Note the RGBColor object's green-channel key really is "grain", not
 * "green" — confirmed directly from the real capture, not a typo here.
 */
function makeSolidColorFillLayer(doc, name, red, green, blue) {
    var makeDesc = new ActionDescriptor();
    makeDesc.putClass(charIDToTypeID("null"), stringIDToTypeID("contentLayer"));
    var usingDesc = new ActionDescriptor();
    usingDesc.putClass(charIDToTypeID("Type"), stringIDToTypeID("solidColorLayer"));
    var colorDesc = new ActionDescriptor();
    colorDesc.putDouble(stringIDToTypeID("red"), red);
    colorDesc.putDouble(stringIDToTypeID("grain"), green);
    colorDesc.putDouble(stringIDToTypeID("blue"), blue);
    usingDesc.putObject(charIDToTypeID("Clr "), stringIDToTypeID("RGBColor"), colorDesc);
    makeDesc.putObject(charIDToTypeID("Usng"), stringIDToTypeID("contentLayer"), usingDesc);
    executeAction(charIDToTypeID("Mk  "), makeDesc, DialogModes.NO);

    var fillLayer = doc.activeLayer;
    fillLayer.name = name;
    return fillLayer;
}

/**
 * Builds `B&W_50%`, `Grey_40%`, `Lighten`, `Darken` (top to bottom) inside
 * a new "CC" group directly above `anchorLayer` (Retouching, or Image if
 * Retouching is missing), plus a hidden standalone `Threshold 1` layer
 * above that. Built bottom-up — each layer created with doc.activeLayer
 * set to the previous one, since a new layer/adjustment always lands
 * directly above whatever's active — so the correct final top-to-bottom
 * order falls out naturally with no separate reordering step.
 *
 * All 5 created layers are plain ArtLayers (adjustment layers are ArtLayer
 * instances in the classic DOM, not LayerSets) — moving an ArtLayer into a
 * LayerSet via PLACEATEND is already proven safe elsewhere in this
 * pipeline (ImageProcessing.jsx's groupNonBackgroundLayers()), so grouping
 * the 4 CC members is a plain PLACEATEND loop. Only the finished "CC"
 * LayerSet itself needs positioning above `anchorLayer`, via
 * `.move(anchorLayer, ElementPlacement.PLACEBEFORE)` — the same kind of
 * relative-move Shadow.jsx already uses reliably for `Shadow/Reflection`.
 */
function buildColorCorrectionGroup(doc, anchorLayer) {
    if (!anchorLayer) {
        Utils.log("buildColorCorrectionGroup: no anchor layer given, skipping.");
        return null;
    }

    doc.activeLayer = anchorLayer;
    var threshold = makeThresholdAdjustmentLayer(doc, "Threshold 1", 255);

    doc.activeLayer = threshold || anchorLayer;
    var darken = makeCurvesAdjustmentLayer(doc, "Darken", 192, 178);

    doc.activeLayer = darken || threshold || anchorLayer;
    var lighten = makeCurvesAdjustmentLayer(doc, "Lighten", 192, 204);

    doc.activeLayer = lighten || darken || threshold || anchorLayer;
    var grey40 = makeHueSaturationAdjustmentLayer(doc, "Grey_40%", -40);

    doc.activeLayer = grey40 || lighten || darken || threshold || anchorLayer;
    var bw50 = makeHueSaturationAdjustmentLayer(doc, "B&W_50%", -50);

    var group;
    try {
        group = doc.layerSets.add();
        group.name = Config.CC_GROUP_NAME;
    } catch (e) {
        Utils.logError("buildColorCorrectionGroup (create group)", e);
        return null;
    }

    var topToBottom = [bw50, grey40, lighten, darken];
    var movedCount = 0;
    for (var i = 0; i < topToBottom.length; i++) {
        if (!topToBottom[i]) {
            continue;
        }
        try {
            doc.activeLayer = topToBottom[i];
            topToBottom[i].move(group, ElementPlacement.PLACEATEND);
            movedCount++;
        } catch (e) {
            Utils.logError("buildColorCorrectionGroup (grouping '" + topToBottom[i].name + "')", e);
        }
    }

    try {
        group.move(anchorLayer, ElementPlacement.PLACEBEFORE);
    } catch (e) {
        Utils.logError("buildColorCorrectionGroup (positioning CC group above '" + anchorLayer.name + "')", e);
    }

    if (threshold) {
        try {
            threshold.move(group, ElementPlacement.PLACEBEFORE);
        } catch (e) {
            Utils.logError("buildColorCorrectionGroup (positioning Threshold 1)", e);
        }
    }

    Utils.log("buildColorCorrectionGroup: built '" + Config.CC_GROUP_NAME + "' group (" +
        movedCount + "/" + topToBottom.length + " layer(s)) above '" + anchorLayer.name + "'.");
    return group;
}
