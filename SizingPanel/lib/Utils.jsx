/**
 * Utils.jsx
 * -----------------------------------------------------------------------
 * Centralized alert + logging so operator-facing messages are consistent
 * across all modules, and so a broken run on one of 100+ machines leaves a
 * log file a developer can actually ask for instead of a verbal "it broke".
 * -----------------------------------------------------------------------
 */

#include "Config.jsx"

// Re-include guard — same reasoning as Config.jsx: this file is pulled in
// from several places in the #include chain.
if (typeof Utils === "undefined") {

var Utils = (function () {

    function logFile() {
        var f = new File(Config.LIBRARY_ROOT.fsName + "/SizingPanel.log");
        return f;
    }

    function timestamp() {
        var d = new Date();
        return d.toISOString ? d.toISOString() : d.toString();
    }

    // Every alert the panel shows to an operator should go through here,
    // not a bare alert(), so message wording stays consistent and gets logged.
    function notify(message) {
        alert(message);
        log("ALERT: " + message);
    }

    var LOG_MAX_BYTES = 1024 * 1024;
    var logRotationChecked = false;

    // Once per run, if the log has grown past LOG_MAX_BYTES, keep it as
    // SizingPanel.log.old (replacing any previous .old) and start fresh, so
    // the file can't grow without limit on a machine that's never cleaned.
    function rotateLogIfNeeded(f) {
        if (logRotationChecked) {
            return;
        }
        logRotationChecked = true;
        if (f.exists && f.length > LOG_MAX_BYTES) {
            var old = new File(f.fsName + ".old");
            if (old.exists) {
                old.remove();
            }
            f.rename(old.name);
        }
    }

    // Non-blocking write to SizingPanel.log next to the library folder.
    function log(message) {
        try {
            var f = logFile();
            rotateLogIfNeeded(f);
            f = logFile();
            f.open("a");
            f.writeln("[" + timestamp() + "] " + message);
            f.close();
        } catch (e) {
            // Logging must never throw and interrupt the operator's run.
        }
    }

    function logError(context, error) {
        var detail = error && error.message ? error.message : error;
        // ExtendScript exceptions carry the throwing line number — include it
        // so a cryptic bridge-level message (e.g. "Bad argument list") can be
        // traced to an exact statement from the log alone, without needing a
        // ScriptListener/batchPlay capture on machines that don't have one.
        if (error && typeof error.line !== "undefined") {
            detail += " (line " + error.line + ")";
        }
        log("ERROR in " + context + ": " + detail);
    }

    /**
     * True if the document currently has an active selection. Accessing
     * `.bounds` on an empty selection throws in the classic DOM — that's
     * the standard (if awkward) way to detect "no selection" — so this
     * wraps it in a try/catch rather than every caller needing to know that.
     */
    function hasActiveSelection(doc) {
        try {
            var bounds = doc.selection.bounds;
            var left = bounds[0].as ? bounds[0].as("px") : Number(bounds[0]);
            var top = bounds[1].as ? bounds[1].as("px") : Number(bounds[1]);
            var right = bounds[2].as ? bounds[2].as("px") : Number(bounds[2]);
            var bottom = bounds[3].as ? bounds[3].as("px") : Number(bounds[3]);
            return (right - left) > 0 && (bottom - top) > 0;
        } catch (e) {
            return false;
        }
    }

    // Shared top-level layer lookup — used by Selection.jsx and
    // ImageProcessing.jsx so "Layer 0" is found the same way everywhere.
    function findLayerByName(doc, name) {
        for (var i = 0; i < doc.layers.length; i++) {
            if (doc.layers[i].name === name) {
                return doc.layers[i];
            }
        }
        return null;
    }

    /**
     * Deletes a layer's user mask via Action Manager (the classic DOM has
     * no direct ArtLayer mask-delete method). No-ops quietly if the layer
     * has no mask. Shared by ImageProcessing.jsx (Step 9) and Shadow.jsx
     * (Hold Shadow / Hold Reflection's base duplicates).
     */
    function deleteLayerMask(doc, layer) {
        var previousActiveLayer = doc.activeLayer;
        doc.activeLayer = layer;
        try {
            var ref = new ActionReference();
            ref.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("Msk "));
            // Wrapped in a full descriptor (matching applyLayerMask() right
            // below) rather than passed as a bare ActionReference — that
            // shortcut form was found unreliable in at least one production
            // Photoshop environment ("Illegal argument - argument 2").
            var desc = new ActionDescriptor();
            desc.putReference(charIDToTypeID("null"), ref);
            executeAction(charIDToTypeID("Dlt "), desc, DialogModes.NO);
        } catch (e) {
            log("deleteLayerMask: no mask to delete on '" + layer.name + "' (" + e.message + ")");
        } finally {
            doc.activeLayer = previousActiveLayer;
        }
    }

    /**
     * Layer > Layer Mask > Apply — bakes the mask into the layer's pixels
     * instead of discarding it. Same underlying Delete ('Dlt ') event as
     * deleteLayerMask(), with an extra Aply=true flag wrapped in a full
     * descriptor. Used by Shadow.jsx's Create Reflection ("apply the
     * existing layer mask to the duplicate — flatten mask into the layer").
     */
    function applyLayerMask(doc, layer) {
        var previousActiveLayer = doc.activeLayer;
        doc.activeLayer = layer;
        try {
            var ref = new ActionReference();
            ref.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("Msk "));
            var desc = new ActionDescriptor();
            desc.putReference(charIDToTypeID("null"), ref);
            desc.putBoolean(charIDToTypeID("Aply"), true);
            executeAction(charIDToTypeID("Dlt "), desc, DialogModes.NO);
        } catch (e) {
            log("applyLayerMask: no mask to apply on '" + layer.name + "' (" + e.message + ")");
        } finally {
            doc.activeLayer = previousActiveLayer;
        }
    }

    /** Splits one CSV line into fields, honoring double-quoted fields that contain commas. */
    function parseCsvLine(line) {
        var result = [];
        var cur = "";
        var inQuotes = false;
        for (var i = 0; i < line.length; i++) {
            var ch = line.charAt(i);
            if (inQuotes) {
                if (ch === '"') {
                    if (line.charAt(i + 1) === '"') {
                        cur += '"';
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    cur += ch;
                }
            } else if (ch === '"') {
                inQuotes = true;
            } else if (ch === ",") {
                result.push(cur);
                cur = "";
            } else {
                cur += ch;
            }
        }
        result.push(cur);
        return result;
    }

    /** Parses raw CSV text into an array of {ColumnName: value} row objects, keyed by the header row. */
    function parseCsvText(text) {
        var lines = text.split(/\r\n|\r|\n/);
        if (lines.length && lines[0].charCodeAt(0) === 0xFEFF) {
            lines[0] = lines[0].substring(1); // strip a leading BOM, if present
        }

        var headers = null;
        var rows = [];
        for (var i = 0; i < lines.length; i++) {
            if (lines[i] === "") {
                continue;
            }
            var fields = parseCsvLine(lines[i]);
            if (!headers) {
                headers = fields;
                continue;
            }
            var row = {};
            for (var c = 0; c < headers.length; c++) {
                row[headers[c]] = fields[c] !== undefined ? fields[c] : "";
            }
            rows.push(row);
        }
        return rows;
    }

    /** Reads and parses a CSV file from disk. Returns [] (and logs) if the file doesn't exist. */
    function readCsvFile(filePath) {
        var file = new File(filePath);
        if (!file.exists) {
            log("readCsvFile: file not found: " + filePath);
            return [];
        }
        file.encoding = "UTF-8";
        file.open("r");
        var content = file.read();
        file.close();
        return parseCsvText(content);
    }

    /** Reads a small text file as a trimmed string. Returns null if it doesn't exist or is empty. */
    function readTextFile(filePath) {
        var file = new File(filePath);
        if (!file.exists) {
            return null;
        }
        file.encoding = "UTF-8";
        file.open("r");
        var content = file.read();
        file.close();
        content = content.replace(/^\s+|\s+$/g, "");
        return content === "" ? null : content;
    }

    /** Writes a small text file, overwriting any existing content. Never throws. */
    function writeTextFile(filePath, content) {
        try {
            var file = new File(filePath);
            file.encoding = "UTF-8";
            file.open("w");
            file.write(content);
            file.close();
        } catch (e) {
            log("writeTextFile: failed to write '" + filePath + "' (" + e.message + ")");
        }
    }

    /**
     * Image > Canvas Size, via Action Manager — NOT doc.resizeCanvas(), which
     * requires an AnchorPosition enum value. That global was found to be
     * missing/broken in at least one production Photoshop environment
     * (surfaced as an opaque "Invalid enumeration value" error thrown from
     * inside the JS expression that reads AnchorPosition.* before
     * resizeCanvas is ever called). This uses only charIDToTypeID/
     * executeAction primitives, which have proven reliable everywhere else
     * in this library, so it has no dependency on that enum object existing.
     *
     * @param {String} verticalKey    "top" | "center" | "bottom" (default "center")
     * @param {String} horizontalKey  "left" | "center" | "right" (default "center")
     */
    function resizeCanvasWithAlignment(doc, widthPx, heightPx, verticalKey, horizontalKey) {
        var horizontalValues = { left: "Left", center: "Cntr", right: "Rght" };
        var verticalValues = { top: "Top ", center: "Cntr", bottom: "Bttm" };

        var hValue = horizontalValues[(horizontalKey || "center").toLowerCase()] || "Cntr";
        var vValue = verticalValues[(verticalKey || "center").toLowerCase()] || "Cntr";

        var desc = new ActionDescriptor();
        desc.putUnitDouble(charIDToTypeID("Wdth"), charIDToTypeID("#Pxl"), widthPx);
        desc.putUnitDouble(charIDToTypeID("Hght"), charIDToTypeID("#Pxl"), heightPx);
        // Required — without it, the Canvas Size action doesn't reliably
        // treat Width/Height as the absolute target size; the canvas can
        // end up at dimensions unrelated to the ones passed in here. This
        // caused fitImageToCanvasWithMargins()'s logged intended canvas
        // size (e.g. 1200x1500) to never match the actual saved file.
        desc.putBoolean(charIDToTypeID("Rlt "), false);
        desc.putEnumerated(charIDToTypeID("Hrzn"), charIDToTypeID("HrzL"), charIDToTypeID(hValue));
        desc.putEnumerated(charIDToTypeID("Vrtc"), charIDToTypeID("VrtL"), charIDToTypeID(vValue));
        executeAction(charIDToTypeID("CnvS"), desc, DialogModes.NO);
    }

    return {
        notify: notify,
        log: log,
        logError: logError,
        findLayerByName: findLayerByName,
        hasActiveSelection: hasActiveSelection,
        deleteLayerMask: deleteLayerMask,
        applyLayerMask: applyLayerMask,
        parseCsvText: parseCsvText,
        readCsvFile: readCsvFile,
        readTextFile: readTextFile,
        writeTextFile: writeTextFile,
        resizeCanvasWithAlignment: resizeCanvasWithAlignment
    };

})();

}
