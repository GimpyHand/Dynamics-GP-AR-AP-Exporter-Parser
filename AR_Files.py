import hashlib
import json
import os
import re
import sys

import pandas as pd
import pdfplumber

# Let the user choose a PDF file; fallback to console input if GUI not available
pdf_path = None
# Prefer command-line arg if provided (enables GUI wrapper to pass a selected PDF)
if len(sys.argv) > 1:
    pdf_path = sys.argv[1]
try:
    # Only prompt for a file if no path was provided via command line
    if not pdf_path:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        pdf_path = filedialog.askopenfilename(
            title="Select PDF", filetypes=[["PDF files", "*.pdf"]]
        )
        try:
            root.update()
        except Exception:
            pass
        finally:
            try:
                root.destroy()
            except Exception:
                pass
except Exception:
    # tkinter may not be available (e.g., headless). Fallback to input below.
    pass

if not pdf_path:
    try:
        pdf_path = input("Enter full path to the PDF file: ").strip().strip('"')
    except Exception:
        pdf_path = ""

rows = []

# --- Corrections memory (training) helpers ---
CORR_FILENAME = "ar_corrections.json"


def _corrections_path():
    try:
        base_dir = os.path.abspath(os.path.dirname(__file__))
    except Exception:
        base_dir = os.getcwd()
    return os.path.join(base_dir, CORR_FILENAME)


def load_corrections():
    path = _corrections_path()
    if os.path.isfile(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict) and "entries" in data:
                return data
        except Exception:
            pass
    return {"schema_version": 1, "entries": {}}


def load_corrections_merged(pdf_dir=None):
    # Merge corrections from app folder and, if provided, the PDF folder
    merged = {"schema_version": 1, "entries": {}, "by_doc_key": {}}
    paths = []
    try:
        paths.append(_corrections_path())
    except Exception:
        pass
    if pdf_dir:
        try:
            paths.insert(
                0, os.path.join(pdf_dir, CORR_FILENAME)
            )  # prefer sibling to PDF
        except Exception:
            pass
    for p in paths:
        try:
            if os.path.isfile(p):
                with open(p, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    if "entries" in data:
                        merged["entries"].update(data.get("entries", {}))
                    if "by_doc_key" in data:
                        merged["by_doc_key"].update(data.get("by_doc_key", {}))
        except Exception:
            continue
    return merged


def save_corrections_prefer_pdf(data, pdf_dir=None):
    # Prefer saving next to the PDF; fall back to app folder
    paths = []
    if pdf_dir:
        paths.append(os.path.join(pdf_dir, CORR_FILENAME))
    paths.append(_corrections_path())
    for p in paths:
        try:
            with open(p, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            return True
        except Exception:
            continue
    return False


def save_corrections(data):
    path = _corrections_path()
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    except Exception:
        pass


def row_signature_from_values(doc_no, date_str, cust_id, rawline):
    # Use multiple fields for stability; include a hash of RawLine to disambiguate duplicates
    raw_hash = hashlib.sha1(
        (rawline or "").encode("utf-8", errors="ignore")
    ).hexdigest()[:10]
    key = f"{doc_no or ''}|{date_str or ''}|{cust_id or ''}|{raw_hash}"
    return hashlib.sha1(key.encode("utf-8", errors="ignore")).hexdigest()


def _norm_date(d):
    try:
        dt = pd.to_datetime(d, errors="coerce")
        if pd.isna(dt):
            return str(d or "").strip()
        return str(dt.date())  # YYYY-MM-DD
    except Exception:
        return str(d or "").strip()


def _norm_amount(a):
    try:
        if a is None or a == "" or (isinstance(a, float) and pd.isna(a)):
            return ""
        val = float(
            str(a).replace("(", "-").replace(")", "").replace("$", "").replace(",", "")
        )
        return f"{val:.2f}"
    except Exception:
        return str(a)


def build_doc_key(doc_no, date_str, cust_id, amount=None):
    # Amount is intentionally ignored to keep keys stable even when Amount is not exported
    return f"{str(doc_no or '').strip()}|{_norm_date(date_str)}|{str(cust_id or '').strip()}"


# Ingest a reviewed Excel (same layout as we export) to update corrections memory
def ingest_reviewed_xlsx(review_xlsx_path):
    try:
        if not os.path.isfile(review_xlsx_path):
            return False
        xls = pd.ExcelFile(review_xlsx_path)
        if "Review" not in xls.sheet_names:
            return False
        df_rev = pd.read_excel(review_xlsx_path, sheet_name="Review")
        if df_rev.empty:
            return False
        # Identify corrected columns
        corrected_cols = [c for c in df_rev.columns if c.endswith("_Corrected")]
        if not corrected_cols or "Signature" not in df_rev.columns:
            return False
        corr = load_corrections_merged(os.path.dirname(review_xlsx_path))
        updated = False
        for _, r in df_rev.iterrows():
            sig = str(r.get("Signature") or "").strip()
            if not sig:
                continue
            fixes = {}
            for cc in corrected_cols:
                base = cc[:-10]  # strip _Corrected
                val = r.get(cc)
                if pd.isna(val) or val == "":
                    continue
                # Normalize money-like columns to float
                if base in ("0-30", "31-45", "45-60", "60-90", "91+"):
                    try:
                        val = float(
                            str(val)
                            .replace("(", "-")
                            .replace(")", "")
                            .replace("$", "")
                            .replace(",", "")
                        )
                    except Exception:
                        pass
                fixes[base] = val
            if fixes:
                corr.setdefault("entries", {})[sig] = {"fix": fixes}
                # Also store by a more stable document key as a fallback
                try:
                    doc_no = r.get("Document Number")
                    date_str = r.get("Date")
                    cust_id = r.get("Customer ID")
                    dkey = build_doc_key(doc_no, date_str, cust_id)
                    if dkey:
                        corr.setdefault("by_doc_key", {})[dkey] = {"fix": fixes}
                except Exception:
                    pass
                updated = True
        if updated:
            save_corrections_prefer_pdf(corr, os.path.dirname(review_xlsx_path))
        return updated
    except Exception:
        return False


date_re = re.compile(r"(?:\d{4}[-\/]\d{2}[-\/]\d{2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})")
money_re = re.compile(r"\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?")
docid_re = re.compile(r"^[A-Z0-9\-_]{2,}")
# Customer header patterns:
# 1) Both ID and Name on the same line (with optional label variants)
cust_header_both_re = re.compile(
    r"^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s{2,}(.+)$"
)
# Be a bit more permissive for spacing between ID and name
cust_header_both_loose_re = re.compile(
    r"^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s+(.+)$"
)
# 2) ID only on this line; name likely on the next line
cust_header_id_only_re = re.compile(
    r"^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s*$"
)

try:
    # Validate the selected/entered PDF path before processing
    if not pdf_path or not os.path.isfile(pdf_path):
        raise FileNotFoundError(f"PDF file not found or not specified: {pdf_path}")
    with pdfplumber.open(pdf_path) as pdf:
        current_customer_id = None
        current_customer_name = None
        awaiting_name = False
        # Try to determine the report end date from filename or first page header
        report_end_date = None
        try:
            # 1) From filename like "April 30, 2025 Aged AR Listing.pdf"
            fname = os.path.basename(pdf_path)
            m_fname = re.search(
                r"(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}",
                fname,
                flags=re.IGNORECASE,
            )
            if m_fname:
                report_end_date = pd.to_datetime(m_fname.group(0), errors="coerce")
            # 2) From first page text: "User Date: 04/30/2025" or similar
            if report_end_date is None and len(pdf.pages) > 0:
                first_text = pdf.pages[0].extract_text() or ""
                m_userdate = re.search(
                    r"User\s*Date\s*:\s*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})",
                    first_text,
                    flags=re.IGNORECASE,
                )
                if m_userdate:
                    report_end_date = pd.to_datetime(
                        m_userdate.group(1), errors="coerce"
                    )
        except Exception:
            report_end_date = None
        # Fallback to today's date if still unknown
        if report_end_date is None:
            try:
                report_end_date = pd.Timestamp.today().normalize()
            except Exception:
                report_end_date = None
        # --- Global pre-pass: detect stable column centers across the whole PDF ---
        global_col_centers = {}
        try:
            centers_accum = {
                "0-30": [],
                "31-45": [],
                "45-60": [],
                "60-90": [],
                "91+": [],
            }
            money_x_all = []
            for _pnum, _page in enumerate(pdf.pages, start=1):
                try:
                    _words = _page.extract_words(
                        x_tolerance=2, y_tolerance=2, keep_blank_chars=False
                    )
                except Exception:
                    _words = []
                if not _words:
                    continue
                # Build lines like main pass
                _lines_map = {}
                for _w in _words:
                    _key = int(round(_w.get("top", 0)))
                    _lines_map.setdefault(_key, []).append(_w)
                _lines_iter = []
                for _key in sorted(_lines_map.keys()):
                    _wlist = sorted(_lines_map[_key], key=lambda x: x.get("x0", 0))
                    _line_text = " ".join(_w.get("text", "") for _w in _wlist).strip()
                    _lines_iter.append((_key, _wlist, _line_text, _wlist))
                # Detect centers on this page (duplicate of the inner logic)
                _targets = {
                    "0-30": [r"0\s*[-–]?\s*30(?:\s*day|\s*days)?"],
                    "31-45": [r"31\s*[-–]?\s*45(?:\s*day|\s*days)?"],
                    "45-60": [r"45\s*[-–]?\s*60(?:\s*day|\s*days)?"],
                    "60-90": [r"60\s*[-–]?\s*90(?:\s*day|\s*days)?"],
                    "91+": [
                        r"91\s*\+",
                        r"91\s*(?:and|&)\s*(?:over|older)",
                        r"91\s*\+?\s*\w*",
                    ],
                }
                _centers = {}
                import re as _re

                for __, _wlist, _line_text, __wl in _lines_iter:
                    if not _line_text:
                        continue
                    _low = _line_text.lower()
                    if not any(
                        tkn in _low for tkn in ["0", "31", "45", "60", "90", "91"]
                    ):
                        pass
                    else:
                        n = len(_wlist)
                        for i in range(n):
                            for j in range(i, min(i + 6, n)):
                                seg_text = " ".join(
                                    w.get("text", "") for w in _wlist[i : j + 1]
                                )
                                seg_low = seg_text.lower()
                                for label, pats in _targets.items():
                                    if label in _centers:
                                        continue
                                    for pat in pats:
                                        if _re.fullmatch(pat, seg_low):
                                            x0 = _wlist[i].get("x0", 0)
                                            x1 = _wlist[j].get("x1", 0)
                                            _centers[label] = (x0 + x1) / 2.0
                                            break
                            if len(_centers) >= 5:
                                pass
                        if len(_centers) >= 5:
                            break
                    # Collect monetary x-centers to enable clustering fallback
                    try:
                        # reuse money regex across tokens
                        _n = len(_wlist)
                        _i = 0
                        while _i < _n:
                            _t = str(_wlist[_i].get("text", ""))
                            if money_re.fullmatch(_t):
                                x0 = _wlist[_i].get("x0", 0)
                                x1 = _wlist[_i].get("x1", 0)
                                money_x_all.append((x0 + x1) / 2.0)
                                _i += 1
                                continue
                            if (
                                _t in ("(", "-")
                                and _i + 1 < _n
                                and money_re.fullmatch(
                                    str(_wlist[_i + 1].get("text", ""))
                                )
                            ):
                                x0 = _wlist[_i].get("x0", 0)
                                x1 = _wlist[_i + 1].get("x1", 0)
                                money_x_all.append((x0 + x1) / 2.0)
                                _i += 2
                                # optional closing paren skip
                                if (
                                    _t == "("
                                    and _i < _n
                                    and str(_wlist[_i].get("text", "")) == ")"
                                ):
                                    _i += 1
                                continue
                            _i += 1
                    except Exception:
                        pass
                # Accumulate
                for k, v in _centers.items():
                    if k in centers_accum:
                        centers_accum[k].append(v)
            # Consolidate as medians for robustness
            import statistics

            for k, vals in centers_accum.items():
                if vals:
                    try:
                        global_col_centers[k] = statistics.median(vals)
                    except Exception:
                        global_col_centers[k] = sum(vals) / len(vals)
            # Fallback: if aging centers missing, infer 5 clusters from monetary x positions
            if not any(
                lbl in global_col_centers
                for lbl in ["0-30", "31-45", "45-60", "60-90", "91+"]
            ):
                try:
                    xs = sorted([float(x) for x in money_x_all])
                    # de-duplicate close positions (within 8 pts)
                    xs_dedup = []
                    for x in xs:
                        if not xs_dedup or abs(xs_dedup[-1] - x) > 8:
                            xs_dedup.append(x)
                    if len(xs_dedup) >= 5:
                        # take 5 quantiles over the right-half of positions
                        qstart = int(len(xs_dedup) * 0.3)
                        xs_rhs = xs_dedup[qstart:]
                        if len(xs_rhs) >= 5:
                            qidx = [
                                int(len(xs_rhs) * p)
                                for p in [0.05, 0.275, 0.5, 0.725, 0.95]
                            ]
                            qidx = [min(max(0, i), len(xs_rhs) - 1) for i in qidx]
                            centers = [xs_rhs[i] for i in qidx]
                            centers = sorted(centers)
                            labels = ["0-30", "31-45", "45-60", "60-90", "91+"]
                            for lbl, xc in zip(labels, centers):
                                global_col_centers[lbl] = xc
                except Exception:
                    pass
        except Exception:
            global_col_centers = {}
        # Build global bucket bounds if we detected at least two aging centers
        global_bucket_bounds = None
        try:
            bucket_labels_order = ["0-30", "31-45", "45-60", "60-90", "91+"]
            items = sorted(
                [
                    (lbl, x)
                    for lbl, x in global_col_centers.items()
                    if lbl in bucket_labels_order
                ],
                key=lambda t: t[1],
            )
            if len(items) >= 2:
                xs_sorted = [x for _, x in items]
                mids = [(a + b) / 2.0 for a, b in zip(xs_sorted, xs_sorted[1:])]
                left_edge = xs_sorted[0] - 45
                right_edge = xs_sorted[-1] + 45
                bounds = [left_edge] + mids + [right_edge]
                labels_by_x = [lbl for lbl, _ in items]
                global_bucket_bounds = list(
                    zip(labels_by_x, zip(bounds[:-1], bounds[1:]))
                )
        except Exception:
            global_bucket_bounds = None
        # --- End global pre-pass ---
        for pagenum, page in enumerate(pdf.pages, start=1):
            # Build a words-by-line structure so we can use x-positions for columns
            try:
                words = page.extract_words(
                    x_tolerance=2, y_tolerance=2, keep_blank_chars=False
                )
            except Exception:
                words = []
            if not words:
                text = page.extract_text()
                if not text:
                    continue
                lines_iter = [
                    (None, None, text_line, []) for text_line in text.split("\n")
                ]  # fallback without coords
            else:
                # Group words by line (use rounded top position)
                lines_map = {}
                for w in words:
                    key = int(round(w.get("top", 0)))
                    lines_map.setdefault(key, []).append(w)
                lines_iter = []
                for key in sorted(lines_map.keys()):
                    wlist = sorted(lines_map[key], key=lambda x: x.get("x0", 0))
                    line_text = " ".join(w.get("text", "") for w in wlist).strip()
                    lines_iter.append((key, wlist, line_text, wlist))

            # Detect column centers from header/footer on this page
            def detect_column_centers(lines_iter_local):
                # returns dict label -> x_center
                targets = {
                    "0-30": [r"0\s*[-–]?\s*30(?:\s*day|\s*days)?"],
                    "31-45": [r"31\s*[-–]?\s*45(?:\s*day|\s*days)?"],
                    "45-60": [r"45\s*[-–]?\s*60(?:\s*day|\s*days)?"],
                    "60-90": [r"60\s*[-–]?\s*90(?:\s*day|\s*days)?"],
                    "91+": [
                        r"91\s*\+",
                        r"91\s*(?:and|&)\s*(?:over|older)",
                        r"91\s*\+?\s*\w*",
                    ],
                }
                centers = {}
                import re as _re

                for _, wlist, line_text, _ in lines_iter_local:
                    if not line_text:
                        continue
                    low = line_text.lower()
                    # Quickly skip lines that don't look like headers
                    if not any(
                        tkn in low for tkn in ["0", "31", "45", "60", "90", "91"]
                    ):
                        continue
                    # Sliding window across words to match targets
                    n = len(wlist)
                    for i in range(n):
                        for j in range(i, min(i + 6, n)):
                            seg_text = " ".join(
                                w.get("text", "") for w in wlist[i : j + 1]
                            )
                            seg_low = seg_text.lower()
                            for label, pats in targets.items():
                                if label in centers:
                                    continue
                                for pat in pats:
                                    if _re.fullmatch(pat, seg_low):
                                        x0 = wlist[i].get("x0", 0)
                                        x1 = wlist[j].get("x1", 0)
                                        centers[label] = (x0 + x1) / 2.0
                                        break
                            # Early exit if we found all
                            if len(centers) >= 5:  # at least aging buckets
                                pass
                    if len(centers) >= 5:
                        # no need to scan more lines
                        break
                return centers

            # Prefer global centers when available to enforce stable horizontal mapping over the whole PDF
            local_col_centers = detect_column_centers(lines_iter)
            use_col_centers = (
                global_col_centers if global_col_centers else local_col_centers
            )
            # Precompute x-boundaries for buckets if detected (prefer global)
            bucket_labels_order = ["0-30", "31-45", "45-60", "60-90", "91+"]
            bucket_bounds = None
            if global_bucket_bounds:
                bucket_bounds = global_bucket_bounds
            else:
                if any(lbl in local_col_centers for lbl in bucket_labels_order):
                    items = sorted(
                        [
                            (lbl, x)
                            for lbl, x in local_col_centers.items()
                            if lbl in bucket_labels_order
                        ],
                        key=lambda t: t[1],
                    )
                    xs_sorted = [x for _, x in items]
                    mids = []
                    for a, b in zip(xs_sorted, xs_sorted[1:]):
                        mids.append((a + b) / 2.0)
                    left_edge = xs_sorted[0] - 30
                    right_edge = xs_sorted[-1] + 30
                    bounds = [left_edge] + mids + [right_edge]
                    labels_by_x = [lbl for lbl, _ in items]
                    bucket_bounds = list(zip(labels_by_x, zip(bounds[:-1], bounds[1:])))
            for line_key, wlist, line, wlist_again in lines_iter:
                line_stripped = (line or "").strip()
                if not line_stripped:
                    continue
                # detect customer header lines (customer ID and optionally name)
                # Only consider header detection on lines that do NOT contain dates or money amounts
                has_money = bool(money_re.search(line_stripped))
                has_date_in_line = bool(date_re.search(line_stripped))
                if not has_money and not has_date_in_line:
                    # Ignore dashed/equals separator lines (page/table separators)
                    if re.fullmatch(r"[-=\s]{3,}", line_stripped):
                        pass  # do not treat as a customer header
                    else:
                        # First: try both ID and Name on the same line
                        m_both = cust_header_both_re.match(
                            line_stripped
                        ) or cust_header_both_loose_re.match(line_stripped)
                        if m_both:
                            current_customer_id = m_both.group(1).strip()
                            current_customer_name = m_both.group(2).strip()
                            awaiting_name = False
                            continue
                        # Second: handle case where only ID is on this line and the next non-empty line is the name
                        m_id_only = cust_header_id_only_re.match(line_stripped)
                        if m_id_only:
                            current_customer_id = m_id_only.group(1).strip()
                            current_customer_name = None
                            awaiting_name = True
                            continue
                # If we are awaiting the name from the next line, capture it here (skip obvious header/footer lines)
                if awaiting_name:
                    # First, try to capture from a labeled line like "Customer Name: XYZ Co"
                    m_name_label = re.match(
                        r"^Customer\s*(?:Name)?\s*:\s*(.+)$",
                        line_stripped,
                        flags=re.IGNORECASE,
                    )
                    if m_name_label:
                        current_customer_name = m_name_label.group(1).strip()
                        awaiting_name = False
                        continue
                    # If this line appears to be a document row or contains money/date, do NOT consume it as a name.
                    # Stop awaiting and allow normal parsing to handle this line as a document row.
                    toks2 = line_stripped.split()
                    looks_like_doc_row = bool(toks2) and docid_re.match(toks2[0])
                    if looks_like_doc_row or has_money or has_date_in_line:
                        awaiting_name = False
                        # fall through to normal parsing of this line
                    else:
                        # Otherwise, if it's not a header/footer, treat as the name
                        if not re.search(
                            r"(Receivables Management|DETAIL HISTORICAL AGED TRIAL BALANCE|Page:|System:|User ID:|Customer Type:|Totals:|====|---|Document:|User Date:|Ranges:|Exclude:)",
                            line_stripped,
                        ):
                            current_customer_name = line_stripped
                            awaiting_name = False
                            continue
                # skip page headers/footers but allow lines that contain money or doc IDs
                if re.search(
                    r"(Receivables Management|DETAIL HISTORICAL AGED TRIAL BALANCE|Page:|System:|User ID:|Customer Type:|Totals:|====|---|Customer:|Document:|User Date:|Ranges:|Exclude:)",
                    line_stripped,
                ):
                    # Still check if it's a customer header
                    continue
                tokens = line.split()
                if not tokens:
                    continue
                # allow parsing doc rows even if customer id hasn't been detected yet
                # (IDs/Names will be filled when detected; rows will still be exported)
                # if not current_customer_id:
                #     continue
                if not docid_re.match(tokens[0]):
                    continue
                # find date token index
                date_idx = None
                doc_date = None
                for i, tok in enumerate(tokens):
                    mdate = date_re.search(tok)
                    if mdate:
                        date_idx = i
                        doc_date = mdate.group(0)
                        break
                if date_idx is None:
                    # try scanning the entire line for a date
                    mline = date_re.search(line)
                    if mline:
                        doc_date = mline.group(0)
                        # approximate the token index by finding the token containing the date text
                        for i, tok in enumerate(tokens):
                            if doc_date in tok:
                                date_idx = i
                                break
                if date_idx is None:
                    continue
                doc_number = tokens[0]
                doc_type = " ".join(tokens[1:date_idx]).strip()
                # ensure doc_date is set (fallback safety)
                doc_date = (
                    doc_date if doc_date is not None else tokens[date_idx].strip()
                )

                # Identify monetary tokens with x positions (use wlist when available)
                def collect_amount_spans(word_list):
                    spans = []  # list of (text, x_center)
                    n = len(word_list or [])
                    i = 0
                    while i < n:
                        w = word_list[i]
                        t = str(w.get("text", ""))

                        # lookahead patterns for negatives or parentheses
                        def make_span(text, i0, i1):
                            x0 = word_list[i0].get("x0", 0)
                            x1 = word_list[i1].get("x1", 0)
                            return (text, (x0 + x1) / 2.0)

                        if money_re.fullmatch(t):
                            spans.append(make_span(t, i, i))
                            i += 1
                            continue
                        if (
                            t in ("(", "-")
                            and i + 1 < n
                            and money_re.fullmatch(word_list[i + 1].get("text", ""))
                        ):
                            text = t + word_list[i + 1]["text"]
                            j = i + 1
                            if (
                                t == "("
                                and j + 1 < n
                                and str(word_list[j + 1].get("text", "")) == ")"
                            ):
                                text = text + ")"
                                j = j + 1
                            spans.append(make_span(text, i, j))
                            i = j + 1
                            continue
                        if (
                            t == "("
                            and i + 2 < n
                            and money_re.fullmatch(word_list[i + 1].get("text", ""))
                            and str(word_list[i + 2].get("text", "")) == ")"
                        ):
                            text = "(" + word_list[i + 1]["text"] + ")"
                            spans.append(make_span(text, i, i + 2))
                            i += 3
                            continue
                        i += 1
                    return spans

                amounts_spans = collect_amount_spans(wlist_again or [])
                monies = [a for a, _ in amounts_spans]
                # Prefer using actual per-column amounts with x positions when present
                if len(monies) >= 2:
                    amount = monies[0]
                    discount = ""
                    writeoff = ""
                    col_0_30 = col_31_45 = col_45_60 = col_60_90 = col_91p = ""
                    # Assign others by nearest header centers if available
                    if bucket_bounds or any(
                        k in (use_col_centers or {}) for k in ("Discount", "Writeoff")
                    ):
                        # Build helper to map x to bucket
                        def bucket_for_x(xc):
                            if not bucket_bounds:
                                return None
                            for lbl, (L, r) in bucket_bounds:
                                if L <= xc <= r:
                                    return lbl
                            # If not inside any interval, pick closest center
                            if bucket_bounds:
                                closest = min(
                                    bucket_bounds,
                                    key=lambda item: abs(
                                        ((item[1][0] + item[1][1]) / 2.0) - xc
                                    ),
                                )[0]
                                return closest
                            return None

                        # Build helper for discount/writeoff
                        def nearest_label(xc, labels):
                            avail = [
                                (lbl, use_col_centers[lbl])
                                for lbl in labels
                                if lbl in use_col_centers
                            ]
                            if not avail:
                                return None
                            return min(avail, key=lambda t: abs(t[1] - xc))[0]

                        for other, xc in amounts_spans[1:]:
                            # try discount/writeoff first if near their centers (within 45 pts)
                            cand = nearest_label(xc, ["Discount", "Writeoff"])
                            if (
                                cand
                                and abs(use_col_centers.get(cand, float("inf")) - xc)
                                <= 45
                            ):
                                if cand == "Discount" and not discount:
                                    discount = other
                                    continue
                                if cand == "Writeoff" and not writeoff:
                                    writeoff = other
                                    continue
                            b = bucket_for_x(xc)
                            if b == "0-30" and not col_0_30:
                                col_0_30 = other
                            elif b == "31-45" and not col_31_45:
                                col_31_45 = other
                            elif b == "45-60" and not col_45_60:
                                col_45_60 = other
                            elif b == "60-90" and not col_60_90:
                                col_60_90 = other
                            elif b == "91+" and not col_91p:
                                col_91p = other
                        # If still empty for all buckets and we have exactly one non-zero, fall back to days logic
                        nonzeros = [
                            v
                            for v in [
                                col_0_30,
                                col_31_45,
                                col_45_60,
                                col_60_90,
                                col_91p,
                            ]
                            if v
                        ]
                        if len(nonzeros) == 0 and len(amounts_spans) >= 2:
                            # try date-based single bucket
                            try:
                                doc_dt = pd.to_datetime(doc_date, errors="coerce")
                                rep_dt = (
                                    pd.to_datetime(report_end_date, errors="coerce")
                                    if report_end_date is not None
                                    else pd.NaT
                                )
                                if not pd.isna(doc_dt) and not pd.isna(rep_dt):
                                    days = int(
                                        (rep_dt.normalize() - doc_dt.normalize()).days
                                    )
                                    val = monies[1]
                                    if days <= 30:
                                        col_0_30 = val
                                    elif days <= 45:
                                        col_31_45 = val
                                    elif days <= 60:
                                        col_45_60 = val
                                    elif days <= 90:
                                        col_60_90 = val
                                    else:
                                        col_91p = val
                            except Exception:
                                pass
                    else:
                        # Fall back to positional order
                        tokens_money = list(monies)
                        while len(tokens_money) < 8:
                            tokens_money.append("")
                        (
                            _,
                            discount,
                            writeoff,
                            col_0_30,
                            col_31_45,
                            col_45_60,
                            col_60_90,
                            col_91p,
                        ) = tokens_money[:8]
                else:
                    # If the line only contains a single monetary value, fall back to date-based bucketing
                    amount = monies[0] if len(monies) == 1 else ""
                    col_0_30 = col_31_45 = col_45_60 = col_60_90 = col_91p = ""
                    try:
                        doc_dt = pd.to_datetime(doc_date, errors="coerce")
                        rep_dt = (
                            pd.to_datetime(report_end_date, errors="coerce")
                            if report_end_date is not None
                            else pd.NaT
                        )
                        if not pd.isna(doc_dt) and not pd.isna(rep_dt):
                            days = int((rep_dt.normalize() - doc_dt.normalize()).days)
                            if days < 0:
                                col_0_30 = amount
                            elif days <= 30:
                                col_0_30 = amount
                            elif days <= 45:
                                col_31_45 = amount
                            elif days <= 60:
                                col_45_60 = amount
                            elif days <= 90:
                                col_60_90 = amount
                            else:
                                col_91p = amount
                    except Exception:
                        pass
                    discount = ""
                    writeoff = ""
                rows.append(
                    {
                        "Customer ID": current_customer_id,
                        "Customer Name": current_customer_name,
                        "Document Number": doc_number,
                        "Type": doc_type,
                        "Date": doc_date,
                        "Discount": discount,
                        "Writeoff": writeoff,
                        "0-30": col_0_30,
                        "31-45": col_31_45,
                        "45-60": col_45_60,
                        "60-90": col_60_90,
                        "91+": col_91p,
                        "Page": pagenum,
                        "RawLine": line_stripped[:200],
                    }
                )
    df = pd.DataFrame(rows)
    # backfill missing customer names within the same customer id group
    try:
        if (
            not df.empty
            and "Customer ID" in df.columns
            and "Customer Name" in df.columns
        ):
            df["Customer Name"] = df.groupby("Customer ID")["Customer Name"].transform(
                lambda s: s.ffill().bfill()
            )
    except Exception:
        pass

    # parse money columns
    def parse_money(x):
        try:
            if x is None or x == "":
                return pd.NA
            return float(
                str(x)
                .replace("(", "-")
                .replace(")", "")
                .replace("$", "")
                .replace(",", "")
            )
        except Exception:
            return pd.NA

    for c in ["Discount", "Writeoff", "0-30", "31-45", "45-60", "60-90", "91+"]:
        if c in df.columns:
            df[c] = df[c].apply(parse_money)

    # Ingest any sibling Reviewed workbook BEFORE applying corrections so same-run fixes take effect
    try:
        base_name = os.path.splitext(os.path.basename(pdf_path))[0]
        out_dir = os.path.dirname(pdf_path) or "."
        reviewed_path = os.path.join(out_dir, f"{base_name}_Parsed_Reviewed.xlsx")
        ok = ingest_reviewed_xlsx(reviewed_path)
        if not ok:
            try:
                import glob

                for cand in glob.glob(os.path.join(out_dir, "*_Parsed_Reviewed.xlsx")):
                    try:
                        ingest_reviewed_xlsx(cand)
                    except Exception:
                        continue
            except Exception:
                pass
    except Exception:
        pass

    # Apply saved corrections (training memory) before validations/export
    applied_count = 0
    try:
        if not df.empty:
            df["Signature"] = df.apply(
                lambda r: row_signature_from_values(
                    r.get("Document Number"),
                    r.get("Date"),
                    r.get("Customer ID"),
                    r.get("RawLine"),
                ),
                axis=1,
            )
            corr = load_corrections_merged(os.path.dirname(pdf_path))
            entries = corr.get("entries", {}) if isinstance(corr, dict) else {}
            by_doc = corr.get("by_doc_key", {}) if isinstance(corr, dict) else {}
            if entries or by_doc:
                for i, r in df.iterrows():
                    # Signature-based fixes (highest precision)
                    sig = r.get("Signature")
                    if sig in entries:
                        for k, v in entries[sig].get("fix", {}).items():
                            if k in df.columns:
                                df.at[i, k] = v
                                applied_count += 1
                    # Doc-key-based fixes (stable across edits)
                    try:
                        dkey = build_doc_key(
                            r.get("Document Number"),
                            r.get("Date"),
                            r.get("Customer ID"),
                        )
                    except Exception:
                        dkey = None
                    if dkey and dkey in by_doc:
                        for k, v in by_doc[dkey].get("fix", {}).items():
                            if k in df.columns:
                                df.at[i, k] = v
                                applied_count += 1
    except Exception:
        pass

    # Basic validations to flag rows for review
    def _validate_row(row):
        try:
            # Basic validation: missing name when ID present
            if row.get("Customer ID") and not row.get("Customer Name"):
                return True
        except Exception:
            return True
        return False

    try:
        if not df.empty:
            df["Needs Review"] = df.apply(_validate_row, axis=1)
    except Exception:
        pass

    # Build Review sheet (exclude totals; add _Corrected columns for training)
    review_cols_base = [
        "Signature",
        "Customer ID",
        "Customer Name",
        "Document Number",
        "Type",
        "Date",
        "0-30",
        "31-45",
        "45-60",
        "60-90",
        "91+",
        "Page",
        "RawLine",
        "Needs Review",
    ]
    df_for_review = df.copy()
    # Drop rows that will be totals later by detecting a literal 'Totals' in Customer ID after we add it; here we don't have it yet.

    # Remove unwanted columns before final export sheet
    for drop_col in ["RawLine", "Discount", "Writeoff", "Signature"]:
        if drop_col in df.columns:
            try:
                df = df.drop(columns=[drop_col])
            except Exception:
                pass

    # Add totals row at bottom for money columns
    money_cols_keep = [
        c for c in ["0-30", "31-45", "45-60", "60-90", "91+"] if c in df.columns
    ]
    totals_row = {
        col: (df[col].sum(skipna=True) if col in money_cols_keep else "")
        for col in df.columns
    }
    # Additionally, place the grand total (sum of aging buckets) into the 5th column of the totals row
    try:
        if len(df.columns) >= 10 and money_cols_keep:
            grand_total = sum((df[col].sum(skipna=True) for col in money_cols_keep))
            fifth_col_name = df.columns[4]
            totals_row[fifth_col_name] = grand_total
    except Exception:
        pass
    # Put label in ID column to indicate totals row
    if "Customer ID" in totals_row:
        totals_row["Customer ID"] = "Totals"
    elif "Document Number" in totals_row:
        totals_row["Document Number"] = "Totals"
    # Append totals row
    try:
        df = pd.concat([df, pd.DataFrame([totals_row])], ignore_index=True)
    except Exception:
        pass

    # Prepare Review DataFrame with corrected columns
    try:
        # Exclude totals row
        df_rev = df_for_review.copy()
        if "Customer ID" in df_rev.columns:
            df_rev = df_rev[df_rev["Customer ID"] != "Totals"]
        # Ensure columns exist
        for c in review_cols_base:
            if c not in df_rev.columns:
                df_rev[c] = pd.NA
        df_rev = df_rev[review_cols_base]
        # Add editable corrected columns (Amount removed by request)
        corrected_targets = [
            "Customer Name",
            "Type",
            "Date",
            "0-30",
            "31-45",
            "45-60",
            "60-90",
            "91+",
        ]
        for t in corrected_targets:
            df_rev[f"{t}_Corrected"] = pd.NA
        df_rev["Review Comments"] = ""
    except Exception:
        df_rev = pd.DataFrame()

    # Build output file paths next to the input PDF, with "_Parsed" appended to the base name
    base_name = os.path.splitext(os.path.basename(pdf_path))[0]
    out_dir = os.path.dirname(pdf_path) or "."
    out_path = os.path.join(out_dir, f"{base_name}_Parsed.xlsx")

    # Try ingesting a sibling Reviewed file to update corrections memory (from a prior run)
    try:
        reviewed_path = os.path.join(out_dir, f"{base_name}_Parsed_Reviewed.xlsx")
        ingest_reviewed_xlsx(reviewed_path)
    except Exception:
        pass

    # Try saving; if the target file is open/locked, save with a numeric suffix
    def write_formatted_excel_both(df_parsed, df_review, path_):
        money_cols = ["0-30", "31-45", "45-60", "60-90", "91+"]
        try:
            with pd.ExcelWriter(path_, engine="xlsxwriter") as writer:
                # Parsed sheet with formatting
                sheet_parsed = "Parsed"
                df_parsed.to_excel(writer, index=False, sheet_name=sheet_parsed)
                workbook = writer.book
                ws = writer.sheets[sheet_parsed]
                cur_fmt = workbook.add_format(
                    {"num_format": "$#,##0.00;[Red]-$#,##0.00"}
                )
                center_fmt = workbook.add_format({"align": "center"})
                bold_top_fmt = workbook.add_format({"bold": True, "top": 2})
                totals_row_idx = len(df_parsed)
                for idx, col in enumerate(df_parsed.columns):
                    series = df_parsed[col]
                    if col in money_cols:

                        def disp_len(v):
                            try:
                                if pd.isna(v):
                                    return 0
                                return len(f"${abs(float(v)):,.2f}") + (
                                    1 if float(v) < 0 else 0
                                )
                            except Exception:
                                s = str(v)
                                return len(s)

                        max_len = (
                            max(
                                len(str(col)),
                                max((disp_len(v) for v in series), default=0),
                            )
                            + 2
                        )
                        ws.set_column(idx, idx, max_len, cur_fmt)
                    else:

                        def text_len(v):
                            s = "" if pd.isna(v) else str(v)
                            return len(s)

                        max_len = (
                            max(
                                len(str(col)),
                                max((text_len(v) for v in series), default=0),
                            )
                            + 2
                        )
                        if col in ("Page", "Type", "Date"):
                            ws.set_column(idx, idx, max_len, center_fmt)
                        else:
                            ws.set_column(idx, idx, max_len)
                ws.set_row(totals_row_idx, None, bold_top_fmt)
                # Review sheet (simple formatting)
                if df_review is not None and not df_review.empty:
                    sheet_rev = "Review"
                    df_review.to_excel(writer, index=False, sheet_name=sheet_rev)
                    ws2 = writer.sheets[sheet_rev]
                    # set widths modestly
                    for idx, col in enumerate(df_review.columns):
                        ws2.set_column(idx, idx, min(max(12, len(str(col)) + 2), 60))
                return
        except Exception:
            with pd.ExcelWriter(path_, engine="openpyxl") as writer:
                sheet_parsed = "Parsed"
                df_parsed.to_excel(writer, index=False, sheet_name=sheet_parsed)
                ws = writer.sheets[sheet_parsed]
                from openpyxl.styles import Alignment, Border, Font, Side
                from openpyxl.utils import get_column_letter

                totals_row_num = len(df_parsed) + 1
                for j, col in enumerate(df_parsed.columns, start=1):
                    col_letter = get_column_letter(j)
                    if col in money_cols:
                        num_fmt = '"$"#,##0.00;[Red]-"$"#,##0.00'
                        for i in range(2, len(df_parsed) + 2):
                            cell = ws.cell(row=i, column=j)
                            cell.number_format = num_fmt

                        def disp_len(v):
                            try:
                                if pd.isna(v):
                                    return 0
                                return len(f"${abs(float(v)):,.2f}") + (
                                    1 if float(v) < 0 else 0
                                )
                            except Exception:
                                s = str(v)
                                return len(s)

                        max_len = (
                            max(
                                len(str(col)),
                                max((disp_len(v) for v in df_parsed[col]), default=0),
                            )
                            + 2
                        )
                    else:

                        def text_len(v):
                            s = "" if pd.isna(v) else str(v)
                            return len(s)

                        max_len = (
                            max(
                                len(str(col)),
                                max((text_len(v) for v in df_parsed[col]), default=0),
                            )
                            + 2
                        )
                    ws.column_dimensions[col_letter].width = max_len
                    if col in ("Page", "Type", "Date"):
                        for i in range(2, len(df_parsed) + 2):
                            ws.cell(row=i, column=j).alignment = Alignment(
                                horizontal="center"
                            )
                # totals styling
                top_side = Side(style="medium")
                for j in range(1, len(df_parsed.columns) + 1):
                    cell = ws.cell(row=totals_row_num, column=j)
                    cell.font = Font(bold=True)
                    if ws.cell(row=2, column=j).number_format:
                        cell.number_format = ws.cell(row=2, column=j).number_format
                    b = cell.border or Border()
                    cell.border = Border(
                        top=top_side, left=b.left, right=b.right, bottom=b.bottom
                    )
                # Review sheet simple
                if df_review is not None and not df_review.empty:
                    sheet_rev = "Review"
                    df_review.to_excel(writer, index=False, sheet_name=sheet_rev)
                    ws2 = writer.sheets[sheet_rev]
                    for j, col in enumerate(df_review.columns, start=1):
                        col_letter = get_column_letter(j)
                        ws2.column_dimensions[col_letter].width = min(
                            max(12, len(str(col)) + 2), 60
                        )

    def try_save_both(df_parsed, df_review, xlsx):
        write_formatted_excel_both(df_parsed, df_review, xlsx)

    try:
        try_save_both(df, df_rev, out_path)
        result = {
            "excel": out_path,
            "rows": len(df),
            "applied_corrections": applied_count,
        }
    except PermissionError:
        base = os.path.splitext(out_path)[0]
        saved = False
        for i in range(1, 100):
            alt_xlsx = f"{base}_v{i}.xlsx"
            try:
                try_save_both(df, df_rev, alt_xlsx)
                result = {
                    "excel": alt_xlsx,
                    "rows": len(df),
                    "note": "Original file locked; saved with version suffix.",
                }
                saved = True
                break
            except PermissionError:
                continue
        if not saved:
            raise
    except OSError as e:
        # Some environments surface permission denials as generic OSError
        if hasattr(e, "winerror") or "denied" in str(e).lower():
            base = os.path.splitext(out_path)[0]
            for i in range(1, 100):
                alt_xlsx = f"{base}_v{i}.xlsx"
                try:
                    try_save_both(df, df_rev, alt_xlsx)
                    result = {
                        "excel": alt_xlsx,
                        "rows": len(df),
                        "note": "Original file locked; saved with version suffix.",
                    }
                    break
                except Exception:
                    continue
        else:
            raise
except Exception as e:
    result = {"error": str(e)}

# Print a concise summary so the user knows what happened
try:
    if isinstance(result, dict):
        if "error" in result:
            print(f"Error: {result['error']}")
        else:
            print(f"Exported Excel: {result['excel']}")
            print(f"Rows exported: {result['rows']}")
    else:
        print(result)
except Exception:
    # Printing should never crash the script
    pass

result

# py -m PyInstaller --noconsole --onefile --name "GP Export Extraction" AR_Files.py
