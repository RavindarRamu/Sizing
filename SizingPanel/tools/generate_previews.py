#!/usr/bin/env python3
"""Regenerates PreviewImages/previews/*.png for the Sizing and Structure Panel.

Cross-platform (Mac and Windows) — uses Pillow. Install once if needed:

    pip install Pillow

Run this after adding or replacing any photo in PreviewImages/. To add a
preview photo for an item: name the file exactly

    <MAIN_CATEGORY>__<SUB_CATEGORY>.png

sanitized the same way the panel does (Panel.jsx's sanitizeForFilename):
uppercase, any run of non-alphanumeric characters squashed to a single
underscore, leading/trailing underscores trimmed — e.g. CSV category
"General-Products" + item "Bracelet Add Shot" -> file
"GENERAL_PRODUCTS__BRACELET_ADD_SHOT.png" — drop it directly in
PreviewImages/ (not PreviewImages/previews/), and re-run this script.

The crop ratio for each item (portrait, landscape, square, whatever) is
looked up automatically from that Main_Category/Sub_Category's row across
all 7 category CSVs in ../csv/ — nothing else needs editing. Each preview is
letterboxed on white to match its CSV row's own canvas aspect ratio (Width x
Height), NOT the source photo's aspect ratio — so what's shown in the panel
is a true preview of the target canvas shape, not just a cropped photo
thumbnail.
"""
import csv
import os
import re

from PIL import Image

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SIZING_PANEL_DIR = os.path.dirname(SCRIPT_DIR)
IMAGES_DIR = os.path.join(SIZING_PANEL_DIR, "PreviewImages")
PREVIEWS_DIR = os.path.join(IMAGES_DIR, "previews")
CSV_DIR = os.path.join(SIZING_PANEL_DIR, "csv")
USERNAMES_CSV_FILE = "USERS.csv"  # not a category CSV — skip it when scanning CSV_DIR

PREVIEW_TARGET_WIDTH = 220  # must match Config.PREVIEW_TARGET_WIDTH in the panel exactly
PAD_COLOR = (255, 255, 255)  # white, matching the panel's own white-ground photography


def sanitize_for_filename(text):
    text = text.strip().upper()
    text = re.sub(r"[^A-Z0-9]+", "_", text)
    return text.strip("_")


def load_csv_ratios():
    ratios = {}
    for filename in sorted(os.listdir(CSV_DIR)):
        if not filename.lower().endswith(".csv") or filename == USERNAMES_CSV_FILE:
            continue
        with open(os.path.join(CSV_DIR, filename), "r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                main_category = (row.get("Main_Category") or "").strip()
                sub_category = (row.get("Sub_Category") or "").strip()
                if not main_category or not sub_category:
                    continue
                try:
                    width = float(row.get("Width") or "")
                    height = float(row.get("Height") or "")
                except ValueError:
                    continue  # blank/non-numeric Width or Height — no crop ratio to derive

                key = sanitize_for_filename(main_category) + "__" + sanitize_for_filename(sub_category)
                ratios[key] = (width, height)
    return ratios


def generate_one(key, csv_w, csv_h, src, dest):
    preview_w = PREVIEW_TARGET_WIDTH
    preview_h = round(PREVIEW_TARGET_WIDTH * csv_h / csv_w)

    with Image.open(src) as im:
        # Flatten any transparency onto the same white ground the team
        # shoots against, so a photo with an alpha channel doesn't end up
        # with a black (or undefined) matte around it in the preview.
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            im = im.convert("RGBA")
            flattened = Image.new("RGB", im.size, PAD_COLOR)
            flattened.paste(im, mask=im.split()[-1])
            im = flattened
        else:
            im = im.convert("RGB")

        src_w, src_h = im.size
        scale = min(preview_w / src_w, preview_h / src_h)
        resized_w = max(1, round(src_w * scale))
        resized_h = max(1, round(src_h * scale))
        resized = im.resize((resized_w, resized_h), Image.LANCZOS)

    canvas = Image.new("RGB", (preview_w, preview_h), PAD_COLOR)
    offset_x = (preview_w - resized_w) // 2
    offset_y = (preview_h - resized_h) // 2
    canvas.paste(resized, (offset_x, offset_y))
    canvas.save(dest, "PNG")

    print("OK: %s -> %dx%d (source %dx%d, CSV ratio %gx%g)" % (
        key, preview_w, preview_h, src_w, src_h, csv_w, csv_h
    ))


def main():
    ratios = load_csv_ratios()
    os.makedirs(PREVIEWS_DIR, exist_ok=True)

    source_files = sorted(
        f for f in os.listdir(IMAGES_DIR)
        if f.lower().endswith(".png") and os.path.isfile(os.path.join(IMAGES_DIR, f))
    )

    if not source_files:
        print("No .png files found directly in " + IMAGES_DIR)
        return

    skipped = 0
    for filename in source_files:
        key = filename[:-4]  # strip ".png"
        src = os.path.join(IMAGES_DIR, filename)
        dest = os.path.join(PREVIEWS_DIR, filename)

        if key not in ratios:
            print("SKIP (no matching CSV row for key \"%s\"): %s" % (key, filename))
            skipped += 1
            continue

        csv_w, csv_h = ratios[key]
        generate_one(key, csv_w, csv_h, src, dest)

    if skipped:
        print("\n%d file(s) skipped — expected for any Main_Category/Sub_Category "
              "that doesn't have a CSV row yet. Re-run this script once it does." % skipped)


if __name__ == "__main__":
    main()
