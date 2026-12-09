/**
 * FileSaveClose.jsx
 * -----------------------------------------------------------------------
 * Responsibility: file saving and closing only. The original source file
 * must never be modified on disk; only the processed copy in the
 * "Completed" folder is written.
 *
 * Spec reference: Master_Prompt.md, Section 5, "File Handling on Submit"
 * and Section 5.2 (TIFF export settings).
 * -----------------------------------------------------------------------
 */

#include "Config.jsx"
#include "Utils.jsx"

function getCompletedFolder(sourceFile) {
    var folder = new Folder(sourceFile.parent.fsName + "/" + Config.COMPLETED_FOLDER_NAME);
    if (!folder.exists) {
        folder.create();
    }
    return folder;
}

function buildTiffSaveOptions(tiffOptions) {
    var opts = new TiffSaveOptions();
    opts.layers = true;
    opts.imageCompression = tiffOptions.lzwCompression ? TIFFEncoding.TIFFLZW : TIFFEncoding.NONE;
    opts.embedColorProfile = tiffOptions.embedColorProfile;
    opts.byteOrder = (tiffOptions.byteOrder === "Macintosh") ? ByteOrder.MACOS : ByteOrder.IBM;
    return opts;
}

/**
 * Base filename + Completed-folder path for the processed copy, derived
 * from the ORIGINAL source file (doc.fullName) — never from any path the
 * document may already have been saved to during this session.
 */
function getCompletedFilePath(doc) {
    var sourceFile = doc.fullName;
    var baseName = decodeURI(sourceFile.name).replace(/\.[^.]+$/, "");
    var completedFolder = getCompletedFolder(sourceFile);
    return new File(completedFolder.fsName + "/" + baseName + ".tif");
}

/**
 * Saves doc as .TIF (preserving layers) into the Completed folder next to
 * the source file, using the TIFF options from Config.TIFF_OPTIONS.
 *
 * Uses saveAs(..., asCopy = true): this writes the processed file to
 * targetFile WITHOUT re-pointing the open document at it, so doc.fullName
 * and the document's on-disk association stay exactly as they were — the
 * original source file is never touched, and closeWithoutSaving() below is
 * guaranteed to have nothing of this save left to discard.
 */
function saveAsTiffToCompleted(doc, tiffOptions) {
    var targetFile = getCompletedFilePath(doc);
    var tiffSaveOptions = buildTiffSaveOptions(tiffOptions);

    doc.saveAs(targetFile, tiffSaveOptions, /* asCopy */ true, Extension.LOWERCASE);
    Utils.log("Saved processed file to: " + targetFile.fsName);

    return targetFile;
}

/**
 * If the SOURCE document has any alpha channel, saves a copy of the source
 * image exactly as it is — same pixels, layers and size, alpha channel(s)
 * kept as real channels — as a .tif in an "Alpha" folder next to the source
 * file, under the source's own name. Call this before any sizing/scaling.
 * saveAs(..., asCopy = true) leaves the open document and the original file
 * untouched. Non-blocking: a failure is logged and the run carries on.
 * Returns true if a file was written.
 */
function saveSourceCopyWithAlpha(doc) {
    try {
        if (doc.channels.length <= doc.componentChannels.length) {
            return false;
        }
        var sourceFile = doc.fullName;
        var baseName = decodeURI(sourceFile.name).replace(/\.[^.]+$/, "");
        var folder = new Folder(sourceFile.parent.fsName + "/" + Config.ALPHA_FOLDER_NAME);
        if (!folder.exists) {
            folder.create();
        }
        var target = new File(folder.fsName + "/" + baseName + ".tif");
        var opts = new TiffSaveOptions();
        opts.layers = true;
        opts.alphaChannels = true;
        opts.embedColorProfile = true;
        doc.saveAs(target, opts, /* asCopy */ true, Extension.LOWERCASE);
        Utils.log("saveSourceCopyWithAlpha: saved " + target.fsName);
        return true;
    } catch (e) {
        Utils.logError("saveSourceCopyWithAlpha", e);
        return false;
    }
}

/**
 * Closes doc WITHOUT saving any edits back to the original source file.
 */
function closeWithoutSaving(doc) {
    doc.close(SaveOptions.DONOTSAVECHANGES);
}
