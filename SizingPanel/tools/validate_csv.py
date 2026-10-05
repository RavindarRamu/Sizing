#!/usr/bin/env python3
"""
validate_csv.py
---------------------------------------------------------------------
Pre-flight check for the 7 category CSVs before they go out to the
100+ user team. Run this after editing any CSV in SizingPanel/csv/ and
before distributing an update.

Checks (for the 7 category CSVs):
  1. Header row matches the canonical column list exactly (order + names).
  2. Guide_Mode is one of: None, Top, Bottom, Between (or blank -> None).
  3. Numeric fields (Width, Height, Resolution, Top, Bottom, Left, Right)
     parse as numbers when present.
  4. No duplicate (Main_Category, Sub_Category) rows within a file.
  5. Guide_Mode isn't blank while Comments holds a Guide_Mode-looking value
     (Top/Bottom/Between) — a data-entry mistake seen in practice: the
     value gets typed into the wrong column and Guide_Mode is left empty.

USERS.csv (Panel.jsx's username dropdown source) has its own single-column
schema and is checked separately, not against the category schema above.

Usage:
    python3 validate_csv.py                 # validates every CSV in ../csv
    python3 validate_csv.py path/to/one.csv # validates a single file
---------------------------------------------------------------------
"""

import csv
import sys
from pathlib import Path

CANONICAL_COLUMNS = [
    "Main_Category", "Sub_Category",
    "Width", "Width_Unit", "Height", "Height_Unit", "Resolution",
    "Top", "Top_Unit", "Bottom", "Bottom_Unit",
    "Left", "Left_Unit", "Right", "Right_Unit",
    "Vertical_Alignment", "Horizontal_Alignment",
    "Selection_Type", "Comments", "Guide_Mode",
]

USERNAMES_FILE = "USERS.csv"
USERNAMES_COLUMNS = ["Username"]

VALID_GUIDE_MODES = {"", "None", "Top", "Bottom", "Between"}
GUIDE_MODE_LOOKING_VALUES = {"Top", "Bottom", "Between"}
NUMERIC_FIELDS = ["Width", "Height", "Resolution", "Top", "Bottom", "Left", "Right"]


def validate_usernames_file(path: Path) -> list[str]:
    errors = []
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != USERNAMES_COLUMNS:
            errors.append(
                f"Header mismatch.\n    Expected: {USERNAMES_COLUMNS}\n    Found:    {reader.fieldnames}"
            )
            return errors

        seen = set()
        for i, row in enumerate(reader, start=2):
            name = (row.get("Username") or "").strip()
            if name == "":
                continue
            if name in seen:
                errors.append(f"Row {i}: duplicate Username '{name}'")
            seen.add(name)
    return errors


def validate_file(path: Path) -> list[str]:
    errors = []
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)

        if reader.fieldnames != CANONICAL_COLUMNS:
            errors.append(
                f"Header mismatch.\n    Expected: {CANONICAL_COLUMNS}\n    Found:    {reader.fieldnames}"
            )
            return errors  # no point row-checking a misaligned file

        seen_keys = set()
        for i, row in enumerate(reader, start=2):  # row 1 is the header
            key = (row.get("Main_Category", "").strip(), row.get("Sub_Category", "").strip())
            if key in seen_keys:
                errors.append(f"Row {i}: duplicate Main_Category/Sub_Category pair {key}")
            seen_keys.add(key)

            guide_mode = (row.get("Guide_Mode") or "").strip()
            comments = (row.get("Comments") or "").strip()

            if guide_mode not in VALID_GUIDE_MODES:
                errors.append(
                    f"Row {i}: invalid Guide_Mode '{guide_mode}' "
                    f"(must be one of None/Top/Bottom/Between, or blank)"
                )
            elif guide_mode == "" and comments in GUIDE_MODE_LOOKING_VALUES:
                errors.append(
                    f"Row {i}: Guide_Mode is blank but Comments is '{comments}' — "
                    f"looks like the Guide_Mode value was typed into the wrong column"
                )

            for field in NUMERIC_FIELDS:
                value = (row.get(field) or "").strip()
                if value == "":
                    continue
                try:
                    float(value)
                except ValueError:
                    errors.append(f"Row {i}: {field} value '{value}' is not numeric")

    return errors


def main(argv: list[str]) -> int:
    if len(argv) > 1:
        targets = [Path(argv[1])]
    else:
        csv_dir = Path(__file__).resolve().parent.parent / "csv"
        targets = sorted(csv_dir.glob("*.csv"))

    if not targets:
        print("No CSV files found to validate.")
        return 1

    total_errors = 0
    for path in targets:
        errors = validate_usernames_file(path) if path.name == USERNAMES_FILE else validate_file(path)
        if errors:
            total_errors += len(errors)
            print(f"FAIL  {path.name}")
            for e in errors:
                print(f"  - {e}")
        else:
            print(f"OK    {path.name}")

    if total_errors:
        print(f"\n{total_errors} issue(s) found — fix before distributing to the team.")
        return 1

    print("\nAll CSVs valid.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
