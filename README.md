# GP Export Extraction

A small Windows desktop utility to extract data from GP (Dynamics GP) Aged AR/AP report PDFs into a formatted Excel file. It provides a simple GUI to choose AR or AP mode, select a PDF, and generates an Excel file next to the source PDF.

- App: GUI built with Tkinter (no console window)
- Build: PyInstaller (spec file included)
- Target users: finance/accounting teams exporting AR/AP PDFs from GP


## Features
- AR mode (Aged AR Listing-style PDFs)
  - Parses customer, document details, dates, and amounts
  - Exports formatted Excel with currency formatting and a totals row
  - Output file name: <BaseName>_Parsed.xlsx (note capital P)
  - If the output Excel is locked/in use, saves with a numeric suffix (e.g., _Parsed_v1.xlsx)
- AP mode (Aged AP Summary by Vendor-style PDFs)
  - Parses vendor, payment method, voucher counts, totals and aging buckets
  - Exports formatted Excel with currency formatting and a totals row
  - Output file name: <BaseName>_parsed.xlsx (note lowercase p)
- Friendly UI: choose AR/AP, select PDF, and see a completion dialog with row count and a small animation


## Getting Started (Run from source)
1. Install Python 3.10+ for Windows (recommended) and ensure “py”/“python” is on PATH.
2. Install dependencies:
   - pip install pdfplumber pandas xlsxwriter openpyxl pillow
3. Run the app:
   - py main.py
   - Select AR or AP, click “Select PDF”, then choose the report PDF exported from GP.
4. Find the output Excel in the same folder as the PDF:
   - AR: <BaseName>_Parsed.xlsx
   - AP: <BaseName>_parsed.xlsx

Notes
- If Excel reports are open/locked, AR mode automatically retries with _vN suffix.
- The app attempts to detect dates and apply reasonable aging bucket logic; PDFs with significantly different layouts may parse less accurately.


## Using the Packaged EXE
- If you have a packaged build (dist/GP Export Extraction.exe or a Release zip), just double-click the EXE.
- No Python installation required on the target machine.


## Build and Release
Two ways to build with PyInstaller:

A) Using the provided spec file (recommended)
- py -m PyInstaller "GP Export Extraction.spec"

B) One-off command example (for reference; main.py header shows options)
- py -m PyInstaller --onefile --windowed --name "GP Export Extraction" --icon "icon.ico" \
  --hidden-import AR_Files --hidden-import AP_Files \
  --add-data "icon.ico;." --add-data "icon.png;." --add-data "dancing.gif;." main.py

Automated build script (preferred on Windows)
- The repository includes build.ps1 to build and package a zip for distribution.
- Examples:
  - powershell -ExecutionPolicy Bypass -File .\build.ps1
  - powershell -ExecutionPolicy Bypass -File .\build.ps1 -Version 1.0.0 -Clean
- Output:
  - dist/GP Export Extraction.exe (or onedir variant)
  - release/GP-Export-Extraction-<Version>-win.zip (upload this in a GitHub Release)


## Files of Interest
- main.py — Tkinter GUI launcher.
- AR_Files.py — AR parsing/export logic.
- AP_Files.py — AP parsing/export logic.
- GP Export Extraction.spec — PyInstaller spec (includes icons and GIF in the bundle).
- build.ps1 — Windows build/packaging script.
- icon.ico, icon.png — app icons.


## Requirements
- Windows 10/11.
- For running from source:
  - Python 3.10+ (Tkinter included with standard CPython installs on Windows)
  - Packages: pdfplumber, pandas, xlsxwriter (optional but preferred), openpyxl (fallback), pillow (for GIF decoding; optional)
- For running the EXE: no additional dependencies.

## OCR Training
- Added a lightweight, trainable feedback loop to `AR_Files.py` so you can correct mistakes and have the extractor learn from them on future runs.
- The script now:
  - Adds a second Excel sheet named `Review` with editable correction columns (`*_Corrected`).
  - Generates a stable per-row `Signature` so the same line can be recognized across runs.
  - Auto-ingests a sibling reviewed workbook (`*_Parsed_Reviewed.xlsx`) and persists your fixes to `ar_corrections.json` (project root).
  - Auto-applies saved corrections to future parses before export.
  - Flags suspect rows with a `Needs Review` column (simple validations like bucket sum vs amount).

### New helper pieces (inside AR_Files.py)
- Corrections store: `ar_corrections.json` with `entries[signature].fix = { field: value }`.
- Row signature: based on `Document Number | Date | Customer ID | RawLine hash`.
- Review ingestion: reads `Review` sheet from a `*_Parsed_Reviewed.xlsx` placed next to the PDF.
- Export: now writes two sheets: `Parsed` (formatted) and `Review` (editable).

### How to use (training workflow)
1) Run as usual. Output: `<Base>_Parsed.xlsx` with sheets:
   - `Parsed`: your final data.
   - `Review`: same rows plus `*_Corrected` columns and `Review Comments`.
2) Open the output and fill only the `*_Corrected` columns for any wrong fields.
3) Save a copy next to the PDF as `<Base>_Parsed_Reviewed.xlsx`.
4) Next run on any GP AR PDF:
   - The script scans for `<Base>_Parsed_Reviewed.xlsx`, ingests corrections, writes/updates `ar_corrections.json`, and auto-applies those fixes by `Signature`.
   - Rows corrected once will be corrected automatically in future.

### Notes
- Fields supported for correction memory: `Customer Name`, `Type`, `Date`, `Amount`, and the aging buckets `0-30`, `31-45`, `45-60`, `60-90`, `91+`.
- Money values in corrections can be typed as numbers (preferred) or with `$`/commas/parentheses; the ingester normalizes them.
- The `Parsed` sheet hides helper columns (`RawLine`, `Signature`) but the `Review` sheet includes them for accurate matching.
- Validations: a `Needs Review` column flags common inconsistencies (e.g., bucket sum != Amount). You can still correct any row even if not flagged.

### Where to look in the code
- New imports: `json`, `hashlib`.
- New helpers after `rows = []`:
  - `load_corrections`, `save_corrections`, `row_signature_from_values`, `ingest_reviewed_xlsx`.
- After DataFrame creation:
  - Apply corrections via `Signature` before validations/export.
  - Build `Review` DataFrame with `*_Corrected` columns.
  - Updated Excel writer to output `Parsed` + `Review` sheets.

### Next optional improvement
- If misplacement is due to column spacing, we can switch to position-based (x-coordinate) assignment for money columns using `pdfplumber` headers. That’s deterministic for fixed GP layouts and works great alongside this training loop.
- 
## Troubleshooting
- “pyinstaller not found” when running build.ps1: Install with pip install pyinstaller, or ensure Python Scripts directory is on PATH. The script will try python -m PyInstaller if pyinstaller isn’t on PATH.
- Output Excel won’t save due to file lock: Close the target Excel file and retry; AR mode also attempts _vN filenames automatically.
- Parsing accuracy: These scripts rely on text extraction from PDFs via pdfplumber. If your report layout is different (headers/columns vary), results may need validation. Consider sharing a sample layout for adjustment.
- No dancing.gif or icons in dialogs when running from source: Ensure the working directory contains icon.ico, icon.png, and dancing.gif (PyInstaller bundles these automatically in the EXE build).


## Privacy & Data Handling
- PDFs are processed locally; no data leaves your machine.
- Output files are created in the same directory as the input PDF.


## Changelog
- v1.0.0 (2025-08-15)
  - Initial public/internal release with AR/AP parsing and Excel export
  - GUI with AR/AP selection and success dialog
  - PyInstaller spec and Windows build script (build.ps1)


## License / Usage
- Internal company use only.
