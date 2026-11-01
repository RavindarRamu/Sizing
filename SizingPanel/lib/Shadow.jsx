/**
 * Shadow.jsx
 * -----------------------------------------------------------------------
 * Responsibility: the 5 shadow/reflection options. All layers created by
 * any of these functions must end up inside the Config.SHADOW_GROUP_NAME
 * group, placed below the product layer(s).
 *
 * Hold Shadow, Hold Reflection, Create Reflection -> plain duplicate
 * layers only, NO automatic Drop Shadow style.
 * Left Bottom Shadow, Bottom Shadow -> the only two options that apply
 * Drop Shadow layer styles automatically.
 *
 * Runs AFTER ImageProcessing.jsx's createFinalImageStructure() (Final_
 * Structure step): these functions duplicate "Image" — Final_Structure's
 * masked copy of Background — while it still carries its Select Subject
 * cutout mask, so each duplicate gets its own independent copy of that
 * mask to work with. The Shadow/Reflection group is kept positioned
 * directly below "Image" in the layer stack, above White Background/
 * Background.
 *
 * Spec reference: Master_Prompt.md, Section 7.
 * -----------------------------------------------------------------------
 */

#include "Config.jsx"
#include "Utils.jsx"

var LEFT_BOTTOM_SHADOW_SETTINGS = {
    blendMode: "multiply",
    opacity: 30,
    useGlobalLight: true,
    angle: 35,
    distance: 17,
    spread: 5,
    size: 30,
    contour: "linear",
    antiAliased: true,
    noise: 0
};

var BOTTOM_SHADOW_SETTINGS = [
    // Shadow 1: the wider, softer ambient shadow. Opacity tuned down from
    // the original 70% spec value to 35%, then further to 20% after
    // production testing.
    {
        blendMode: "multiply", opacity: 20, useGlobalLight: true, angle: 90, distance: 30,
        spread: 5, size: 55, contour: "linear", antiAliased: true, noise: 0
    },
    // Shadow 2: the tight contact shadow directly under the product.
    // blurScale overrides DROP_SHADOW_BLUR_SCALE for just this instance —
    // at the default scale this came out looking too soft/faint for a
    // contact shadow's job; tune this value (not DROP_SHADOW_BLUR_SCALE,
    // which Shadow 1 and Left Bottom Shadow also rely on) if it still
    // isn't crisp enough.
    // distance tuned down from the original 8px spec value to 2px — the
    // full 8px downward shift combined with the blur created a faded
    // "gap" right where the shifted shape's own soft top edge met the
    // product's bottom edge, instead of a clean contact line. At 2px, the
    // shadow still sits close enough to read as touching, without a
    // visible gap.
    {
        blendMode: "multiply", opacity: 100, useGlobalLight: true, angle: 90, distance: 2,
        spread: 0, size: 15, contour: "linear", antiAliased: true, noise: 0, blurScale: 0.2
    }
];

// Photoshop's Layer Style "Size" (blur) slider is visually tighter than an
// equal-radius Gaussian Blur filter applied via buildRasterizedDropShadowLayer()
// — using `size` directly as the blur radius came out over-feathered in
// testing. This scales it down; tune here if shadows still look too soft
// (lower) or too hard-edged (raise) — 1.0 would be the original literal
// "Size" value.
var DROP_SHADOW_BLUR_SCALE = 0.4;

/** The layer every shadow/reflection option duplicates from. */
function getProductLayer(doc) {
    // "Image" (Final_Structure's masked duplicate of Background) is the
    // product layer once it exists; "Layer 0" is the fallback for running
    // this before Final_Structure has run.
    return Utils.findLayerByName(doc, "Image") || Utils.findLayerByName(doc, "Layer 0") || doc.activeLayer;
}

function getLayerBoundsPx(layer) {
    var b = layer.bounds;
    return {
        left: b[0].as ? b[0].as("px") : Number(b[0]),
        top: b[1].as ? b[1].as("px") : Number(b[1]),
        right: b[2].as ? b[2].as("px") : Number(b[2]),
        bottom: b[3].as ? b[3].as("px") : Number(b[3])
    };
}

/**
 * Finds the Shadow/Reflection group if it already exists, otherwise
 * creates it — and always (re-)positions it directly below the product
 * layer ("Image" once Final_Structure has run, else "Layer 0"), per
 * Section 7's Group Structure rule. Not the very bottom of the whole
 * document — Final_Structure's White Background / Background layers sit
 * further down and must stay below the shadow group, not above it.
 */
function getOrCreateShadowGroup(doc) {
    var group = null;
    for (var i = 0; i < doc.layerSets.length; i++) {
        if (doc.layerSets[i].name === Config.SHADOW_GROUP_NAME) {
            group = doc.layerSets[i];
            break;
        }
    }
    if (!group) {
        group = doc.layerSets.add();
        group.name = Config.SHADOW_GROUP_NAME;
    }

    var productLayer = getProductLayer(doc);
    group.move(productLayer, ElementPlacement.PLACEAFTER);

    return group;
}

/**
 * 1. Hold Shadow — duplicate, delete mask, place in group. Base layer
 * only; no automatic styling. Also the shared base used by
 * leftBottomShadow()/bottomShadow(), which style this same duplicate.
 */
function holdShadow(doc) {
    var group = getOrCreateShadowGroup(doc);
    var productLayer = getProductLayer(doc);

    var shadow = productLayer.duplicate(group, ElementPlacement.INSIDE);
    shadow.name = "Shadow";
    Utils.deleteLayerMask(doc, shadow);

    return shadow;
}

/**
 * 2. Hold Reflection — same as Hold Shadow, plus one extra duplicate
 * ("Grounding Shadow") in the same group. Both remain plain, unstyled
 * duplicates.
 */
function holdReflection(doc) {
    var group = getOrCreateShadowGroup(doc);
    var productLayer = getProductLayer(doc);

    var reflection = productLayer.duplicate(group, ElementPlacement.INSIDE);
    reflection.name = "Reflection";
    Utils.deleteLayerMask(doc, reflection);

    var grounding = productLayer.duplicate(group, ElementPlacement.INSIDE);
    grounding.name = "Grounding Shadow";
    Utils.deleteLayerMask(doc, grounding);

    return { reflection: reflection, grounding: grounding };
}

/**
 * 3. Create Reflection — duplicate, apply (flatten) its mask, rotate 180°
 * + flip horizontal (nets out to a top-to-bottom mirror), position
 * touching the product's bottom edge, plus a plain "Grounding Shadow"
 * duplicate. No automatic Drop Shadow styling.
 */
function createReflection(doc) {
    var group = getOrCreateShadowGroup(doc);
    var productLayer = getProductLayer(doc);

    var reflection = productLayer.duplicate(group, ElementPlacement.INSIDE);
    reflection.name = "Reflection";
    Utils.applyLayerMask(doc, reflection);

    // AnchorPosition argument omitted — it's optional on both rotate() and
    // resize() and defaults to the layer's own center, which is what
    // MIDDLECENTER would have specified anyway. Dropped because that enum
    // global was found to be missing/broken in at least one production
    // Photoshop environment (see Utils.resizeCanvasWithAlignment()).
    reflection.rotate(180);
    reflection.resize(-100, 100); // horizontal flip via negative-width resize

    var productBounds = getLayerBoundsPx(productLayer);
    var reflectionBounds = getLayerBoundsPx(reflection);
    var deltaY = productBounds.bottom - reflectionBounds.top;
    // Explicit UnitValue("px") — translate() interprets bare numbers using
    // the current ruler-unit preference, not always pixels (see
    // ImageProcessing.jsx's fitImageToCanvasWithMargins for the bug this
    // caused: a plain-number translate got interpreted in centimeters,
    // pushing an entire layer off-canvas).
    reflection.translate(UnitValue(0, "px"), UnitValue(deltaY, "px"));
    reflection.opacity = 30;

    var grounding = productLayer.duplicate(group, ElementPlacement.INSIDE);
    grounding.name = "Grounding Shadow";
    Utils.deleteLayerMask(doc, grounding);
    setLayerBlendMode(doc, grounding, "Mltp");

    return { reflection: reflection, grounding: grounding };
}

/**
 * Sets a layer's blend mode via Action Manager rather than the classic-DOM
 * `layer.blendMode = BlendMode.X` property. BlendMode is a classic-DOM
 * enum global of the same kind as AnchorPosition, which was found
 * missing/broken in at least one production Photoshop environment earlier
 * in this project — this avoids that risk entirely. "Mltp" (Multiply) is
 * a raw charID, not a property read off any such global.
 */
function setLayerBlendMode(doc, layer, blendModeCharID) {
    try {
        doc.activeLayer = layer;
        var targetRef = new ActionReference();
        targetRef.putEnumerated(charIDToTypeID("Lyr "), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
        var desc = new ActionDescriptor();
        desc.putReference(charIDToTypeID("null"), targetRef);
        var layerDesc = new ActionDescriptor();
        layerDesc.putEnumerated(charIDToTypeID("Md  "), charIDToTypeID("BlnM"), charIDToTypeID(blendModeCharID));
        desc.putObject(charIDToTypeID("T   "), charIDToTypeID("Lyr "), layerDesc);
        executeAction(charIDToTypeID("setd"), desc, DialogModes.NO);
    } catch (e) {
        Utils.logError("setLayerBlendMode", e);
    }
}

/**
 * Builds one Drop-Shadow-style shadow as a genuinely separate, rasterized
 * layer — duplicate the product layer, bake its mask into real pixel
 * transparency, fill the silhouette solid black, Gaussian Blur, offset by
 * angle/distance, set blend mode/opacity. This deliberately does NOT use
 * Photoshop's live Drop Shadow layer style + "Layer Style > Create Layer":
 * the style itself applies fine, but "Create Layer"'s Action Manager event
 * (createLayersFromLayerEffects) was found unrecognized on at least one
 * production Photoshop version (2026), with no capture tool available to
 * find its replacement. Building the shadow directly from documented,
 * version-stable operations (duplicate/fill/applyGaussianBlur/translate)
 * sidesteps that risk entirely, at the cost of only approximating
 * Photoshop's own Drop Shadow algorithm (Spread is approximated as a
 * reduced effective blur radius; Contour/Noise are not reproduced).
 */
function buildRasterizedDropShadowLayer(doc, sourceLayer, group, settings, layerName) {
    var shadowLayer = sourceLayer.duplicate(group, ElementPlacement.INSIDE);
    shadowLayer.name = layerName;

    // Bake the mask into actual pixel transparency first, so the blur
    // below softens the silhouette's edge instead of stopping abruptly at
    // a still-sharp mask boundary.
    Utils.applyLayerMask(doc, shadowLayer);

    // Fill the existing silhouette solid black (Drop Shadow's color is
    // always black in this spec). preserveTransparency=true fills only
    // already-opaque pixels and leaves transparent areas untouched, with
    // no need to separately load a transparency-based selection.
    try {
        doc.activeLayer = shadowLayer;
        doc.selection.selectAll();
        var black = new SolidColor();
        black.rgb.red = 0;
        black.rgb.green = 0;
        black.rgb.blue = 0;
        doc.selection.fill(black, undefined, 100, true);
        doc.selection.deselect();
    } catch (e) {
        Utils.logError("buildRasterizedDropShadowLayer (fill black)", e);
    }

    // "Spread" chokes the shadow's core before the blur softens the edge —
    // approximated here as a reduced effective blur radius. The blur scale
    // (settings.blurScale if given, else the shared DROP_SHADOW_BLUR_SCALE
    // default) additionally corrects for Photoshop's Layer Style "Size"
    // blur being visually tighter than an equal-radius Gaussian Blur
    // filter — a per-settings override lets one shadow instance (e.g. a
    // tight contact shadow) be tuned without affecting any other.
    var blurScale = (settings.blurScale !== undefined) ? settings.blurScale : DROP_SHADOW_BLUR_SCALE;
    var spreadFactor = 1 - (settings.spread || 0) / 100;
    var blurRadius = Math.max(0, (settings.size || 0) * spreadFactor * blurScale);
    if (blurRadius > 0) {
        try {
            shadowLayer.applyGaussianBlur(blurRadius);
        } catch (e) {
            Utils.logError("buildRasterizedDropShadowLayer (Gaussian Blur)", e);
        }
    }

    // Offset by angle/distance. Photoshop's Drop Shadow angle convention:
    // 0deg = light from the right, 90deg = light from the top; the shadow
    // is cast opposite the light. dx = -distance*cos(angle), dy =
    // distance*sin(angle) (image Y grows downward, unlike math convention).
    var angleRad = (settings.angle || 0) * Math.PI / 180;
    var dx = -(settings.distance || 0) * Math.cos(angleRad);
    var dy = (settings.distance || 0) * Math.sin(angleRad);
    try {
        // Explicit UnitValue("px") — translate() interprets bare numbers
        // using the current ruler-unit preference, not always pixels (see
        // ImageProcessing.jsx's fitImageToCanvasWithMargins for the bug
        // this caused elsewhere in this project).
        shadowLayer.translate(UnitValue(dx, "px"), UnitValue(dy, "px"));
    } catch (e) {
        Utils.logError("buildRasterizedDropShadowLayer (translate)", e);
    }

    setLayerBlendMode(doc, shadowLayer, "Mltp");
    shadowLayer.opacity = settings.opacity || 100;

    return shadowLayer;
}

/**
 * 4. Left Bottom Shadow — a single rasterized shadow layer
 * (LEFT_BOTTOM_SHADOW_SETTINGS) inside the Shadow/Reflection group.
 */
function leftBottomShadow(doc) {
    var group = getOrCreateShadowGroup(doc);
    var productLayer = getProductLayer(doc);
    return buildRasterizedDropShadowLayer(doc, productLayer, group, LEFT_BOTTOM_SHADOW_SETTINGS, "Shadow");
}

/**
 * 5. Bottom Shadow — both BOTTOM_SHADOW_SETTINGS instances as two separate
 * stacked rasterized shadow layers inside the Shadow/Reflection group
 * (rather than two Layer Style instances merged via Create Layer — see
 * buildRasterizedDropShadowLayer()'s header comment for why).
 */
function bottomShadow(doc) {
    var group = getOrCreateShadowGroup(doc);
    var productLayer = getProductLayer(doc);
    var shadow1 = buildRasterizedDropShadowLayer(doc, productLayer, group, BOTTOM_SHADOW_SETTINGS[0], "Shadow 1");
    var shadow2 = buildRasterizedDropShadowLayer(doc, productLayer, group, BOTTOM_SHADOW_SETTINGS[1], "Shadow 2");
    return { shadow1: shadow1, shadow2: shadow2 };
}
