import os
import re

import pandas as pd
import pdfplumber

# This script parses an "Aged AP" summary report (by Vendor) PDF and exports an Excel next to the PDF
# Expected exported columns:
#   Vendor ID, Name, Payment Method, # of vouchers, Total, Current Period, 31-60 Days, 61-90 Days, 91 and Over
# Notes:
# - We detect the table header line (containing Vendor/Payment/Current/etc.).
# - We then parse subsequent lines by splitting on 2+ spaces. This tolerates names with spaces.
# - We attempt to filter out subtotal/total/footer lines.
# - We normalize amounts (remove $, commas, parentheses for negatives).

# Let the user choose a PDF file; fallback to console input if GUI not available
pdf_path = None
# Prefer command-line arg if provided (enables GUI wrapper to pass a selected PDF)
import sys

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
            title="Select Aged AP PDF",
            filetypes=[["PDF files", "*.pdf"], ["All files", "*.*"]],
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
    # tkinter may not be available (e.g., headless). We'll fallback to input below.
    pass

if not pdf_path:
    try:
        pdf_path = input("Enter full path to the Aged AP PDF file: ").strip().strip('"')
    except Exception:
        pdf_path = ""

rows = []

split_re = re.compile(r"\s{2,}")
# Keywords to identify header and ignore footer/subtotal lines
header_keywords = [
    "vendor id",
    "vendor",
    "name",
    "payment",
    "method",
    "current",
    "31-60",
    "61-90",
    "91",
    "due",
    "total",
    "vouchers",
]
footer_markers = re.compile(
    r"^(?:report|batch|company)\s+total|^grand\s+total|^page\s+\d+|^totals?:|^====|^----|^subtotals?",
    flags=re.IGNORECASE,
)
non_data_line_markers = re.compile(
    r"(Aged\s*AP|Accounts\s*Payable|Page:|User ID:|User Date:|Ranges:|Exclude:|Currency:|Functional:|====|----)",
    flags=re.IGNORECASE,
)

# Utility parsers


def is_amount_token(tok: str) -> bool:
    t = (tok or "").strip()
    if t == "":
        return False
    if t == "-":
        return True
    # Allow parentheses negatives and optional $
    return bool(re.fullmatch(r"\(?-?\$?[0-9,]+(?:\.[0-9]{2})?\)?", t))


def parse_money(x):
    if x is None:
        return pd.NA
    s = str(x).strip()
    if s == "" or s == "-":
        return pd.NA
    try:
        s2 = s.replace("$", "").replace(",", "").replace("(", "-").replace(")", "")
        return float(s2)
    except Exception:
        return pd.NA


def parse_int(x):
    if x is None:
        return pd.NA
    s = str(x).strip()
    if s == "" or s == "-":
        return pd.NA
    try:
        return int(float(s.replace(",", "")))
    except Exception:
        return pd.NA


# Attempts to map a split row to our target columns. Returns dict or None.


def map_row(parts):
    # We expect something like 9 fields:
    # [Vendor ID, Name, Payment Method, # vouchers, Due/Total, Current, 31-60, 61-90, 91 and Over]
    # However, PDF extraction can vary; we handle 8-10+ parts heuristically.
    if len(parts) < 6:
        return None

    # Heuristic: last 4 numeric columns correspond to Current, 31-60, 61-90, 91+ (or 91 and Over)
    # Preceded by a Total/Due column, and before that a count column, payment method, and name/id.
    # We'll start from the end to identify numeric tails.
    nums = []
    for i in range(len(parts) - 1, -1, -1):
        if is_amount_token(parts[i]):
            nums.append(i)
        else:
            break
    # We need at least 4 trailing numeric-like fields (aging buckets); plus ideally one more for Total
    # Often the buckets are exactly 4 values; sometimes Total precedes them, sometimes follows, but the requirement says 'Due (Total)' is a separate column typically before buckets.
    # We'll assume last 4 are aging buckets and the one before them (if present) is Total.
    if len(nums) < 4:
        return None

    idx_last = len(parts) - 1
    aging_91_idx = idx_last
    aging_61_90_idx = idx_last - 1
    aging_31_60_idx = idx_last - 2
    current_idx = idx_last - 3

    total_idx = current_idx - 1 if current_idx - 1 >= 0 else None

    # Before total_idx: should be count (vouchers) and payment method, then name, then vendor ID
    # We'll try to pick voucher count as the nearest integer-like field to the left of total_idx
    vouchers_idx = None
    pay_method_idx = None
    vendor_id_idx = 0
    name_idx = None

    # Start scanning left from (total_idx - 1) for an int-like token
    search_left_start = (total_idx - 1) if total_idx is not None else (current_idx - 1)
    for i in range(search_left_start, -1, -1):
        if re.fullmatch(r"[0-9,]+", parts[i].strip()):
            vouchers_idx = i
            break
    # Assume payment method is a short token just to the left of vouchers
    if vouchers_idx is not None and vouchers_idx - 1 >= 0:
        pay_method_idx = vouchers_idx - 1
        # Remaining left segment spans vendor id + name
        left_segment = parts[:pay_method_idx]
    else:
        # If no vouchers found, assume pay method is just before total/current
        pay_method_idx = search_left_start
        left_segment = parts[:pay_method_idx]

    # Split left segment into vendor id and name: assume ID is first token-like, rest joined as name
    # If the left segment has at least 2 parts, treat first as ID and the rest as Name
    if len(left_segment) >= 2:
        vendor_id = left_segment[0].strip()
        name = " ".join(s.strip() for s in left_segment[1:] if s is not None)
    elif len(left_segment) == 1:
        vendor_id = left_segment[0].strip()
        name = ""
    else:
        vendor_id = ""
        name = ""

    # Build row dict
    row = {
        "Vendor ID": vendor_id,
        "Name": name,
        "Payment Method": parts[pay_method_idx].strip()
        if pay_method_idx is not None and 0 <= pay_method_idx < len(parts)
        else "",
        "# of vouchers": parts[vouchers_idx].strip()
        if vouchers_idx is not None and 0 <= vouchers_idx < len(parts)
        else "",
        "Total": parts[total_idx].strip()
        if total_idx is not None and 0 <= total_idx < len(parts)
        else "",
        "Current Period": parts[current_idx].strip()
        if 0 <= current_idx < len(parts)
        else "",
        "31-60 Days": parts[aging_31_60_idx].strip()
        if 0 <= aging_31_60_idx < len(parts)
        else "",
        "61-90 Days": parts[aging_61_90_idx].strip()
        if 0 <= aging_61_90_idx < len(parts)
        else "",
        "91 and Over": parts[aging_91_idx].strip()
        if 0 <= aging_91_idx < len(parts)
        else "",
    }
    return row


result = None

try:
    # Validate the selected/entered PDF path before processing
    if not pdf_path or not os.path.isfile(pdf_path):
        raise FileNotFoundError(f"PDF file not found or not specified: {pdf_path}")

    with pdfplumber.open(pdf_path) as pdf:
        # Pattern-based parsing based on observed AP summary layout
        vendor_line_re = re.compile(
            r"Vendor\s*ID\s*:\s*(?P<vid>\S+)\s+Name\s*:\s*(?P<name>.+?)\s+Class\s*ID\s*:\s*\S+\s+Payment\s*Method\s*:\s*(?P<pm>.*)$",
            re.IGNORECASE,
        )
        vouchers_line_re = re.compile(
            r"Voucher\(s\)\s*:\s*(?P<count>\d+)\s+Aged\s+Totals\s*:\s*(?P<due>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)\s+(?P<current>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)\s+(?P<d31_60>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)\s+(?P<d61_90>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)\s+(?P<d91p>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)$",
            re.IGNORECASE,
        )
        current_vendor = {"vid": None, "name": None, "pm": None}
        for pagenum, page in enumerate(pdf.pages, start=1):
            text = page.extract_text() or ""
            if not text:
                continue
            for raw_line in text.split("\n"):
                line = raw_line.strip()
                if not line:
                    continue

                # Ignore page/report headers
                if non_data_line_markers.search(line) or footer_markers.search(line):
                    continue
                if re.fullmatch(r"[-=]{5,}", line):
                    continue

                # Capture vendor header line (ID, Name, Payment Method)
                m_v = vendor_line_re.search(line)
                if m_v:
                    current_vendor["vid"] = m_v.group("vid").strip()
                    current_vendor["name"] = m_v.group("name").strip()
                    current_vendor["pm"] = (m_v.group("pm") or "").strip()
                    continue

                # Capture vouchers + aged totals line
                m_t = vouchers_line_re.search(line)
                if m_t and current_vendor["vid"]:
                    row = {
                        "Vendor ID": current_vendor["vid"],
                        "Name": current_vendor["name"] or "",
                        "Payment Method": current_vendor["pm"] or "",
                        "# of vouchers": m_t.group("count").strip(),
                        "Total": m_t.group("due").strip(),
                        "Current Period": m_t.group("current").strip(),
                        "31-60 Days": m_t.group("d31_60").strip(),
                        "61-90 Days": m_t.group("d61_90").strip(),
                        "91 and Over": m_t.group("d91p").strip(),
                    }
                    rows.append(row)
                    continue

                # Fallback to previous heuristic-based parsing if a different layout is encountered
                parts = [p for p in split_re.split(line) if p is not None and p != ""]
                if len(parts) < 2:
                    continue
                low = line.lower()
                if (
                    low.startswith("subtotal")
                    or low.startswith("total ")
                    or low.endswith(" total")
                ):
                    continue
                mapped = map_row(parts)
                if mapped is None:
                    continue
                has_any_amount = any(
                    is_amount_token(str(mapped.get(c, "")))
                    for c in [
                        "Total",
                        "Current Period",
                        "31-60 Days",
                        "61-90 Days",
                        "91 and Over",
                    ]
                )
                if (mapped.get("Vendor ID") or "") == "" or not has_any_amount:
                    continue
                rows.append(mapped)

    df = pd.DataFrame(rows)

    # Type conversions and cleaning
    if not df.empty:
        if "# of vouchers" in df.columns:
            df["# of vouchers"] = df["# of vouchers"].apply(parse_int)
        for col in [
            "Total",
            "Current Period",
            "31-60 Days",
            "61-90 Days",
            "91 and Over",
        ]:
            if col in df.columns:
                df[col] = df[col].apply(parse_money)

    # Add totals row at bottom for money columns
    try:
        money_cols_keep = [
            c
            for c in [
                "Total",
                "Current Period",
                "31-60 Days",
                "61-90 Days",
                "91 and Over",
            ]
            if c in df.columns
        ]
        totals_row = {
            col: (df[col].sum(skipna=True) if col in money_cols_keep else "")
            for col in df.columns
        }
        if "Vendor ID" in totals_row:
            totals_row["Vendor ID"] = "Totals"
        elif "Name" in totals_row:
            totals_row["Name"] = "Totals"
        elif len(df.columns) > 0:
            # Fallback to first column
            first_col = df.columns[0]
            totals_row[first_col] = "Totals"
        df = pd.concat([df, pd.DataFrame([totals_row])], ignore_index=True)
    except Exception:
        pass

    # Build output file paths next to the input PDF, with "_parsed" appended to the base name
    base_name = os.path.splitext(os.path.basename(pdf_path))[0]
    out_dir = os.path.dirname(pdf_path) or "."
    out_path = os.path.join(out_dir, f"{base_name}_parsed.xlsx")

    # Save Excel with formatting (autofit columns and currency with red negatives)
    def write_formatted_excel(df_, path_, money_cols, sheet_name="Sheet1"):
        try:
            # Try using xlsxwriter for best formatting control
            with pd.ExcelWriter(path_, engine="xlsxwriter") as writer:
                df_.to_excel(writer, index=False, sheet_name=sheet_name)
                workbook = writer.book
                worksheet = writer.sheets[sheet_name]
                # Currency format with negatives in red
                cur_fmt = workbook.add_format(
                    {"num_format": "$#,##0.00;[Red]-$#,##0.00"}
                )
                # Center alignment for count-type column
                center_fmt = workbook.add_format({"align": "center"})
                # Distinct totals row format: bold with top border
                bold_top_fmt = workbook.add_format({"bold": True, "top": 2})
                # Determine index of totals row in the worksheet (0-based row index inside sheet)
                totals_row_idx = len(df_)
                # Compute and set column widths, applying currency format to money columns
                for idx, col in enumerate(df_.columns):
                    series = df_[col]
                    if col in money_cols:
                        # Determine max display width considering currency symbols and commas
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
                        worksheet.set_column(idx, idx, max_len, cur_fmt)
                    elif col == "# of vouchers":
                        # Center-align the vouchers count column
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
                        worksheet.set_column(idx, idx, max_len, center_fmt)
                    else:
                        # Non-money column width based on header and values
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
                        worksheet.set_column(idx, idx, max_len)
                # Apply bold format with top border to totals row
                worksheet.set_row(totals_row_idx, None, bold_top_fmt)
                # Done when context manager exits
                return
        except Exception:
            # Fallback to openpyxl if xlsxwriter is unavailable
            with pd.ExcelWriter(path_, engine="openpyxl") as writer:
                df_.to_excel(writer, index=False, sheet_name=sheet_name)
                ws = writer.sheets[sheet_name]
                from openpyxl.styles import Alignment, Border, Font, Side
                from openpyxl.utils import get_column_letter

                # Determine totals row number in Excel (1-based), including header
                totals_row_num = len(df_) + 1
                # Apply number formats and compute column widths
                for j, col in enumerate(df_.columns, start=1):
                    col_letter = get_column_letter(j)
                    if col in money_cols:
                        num_fmt = '"$"#,##0.00;[Red]-"$"#,##0.00'
                        for i in range(2, len(df_) + 2):
                            cell = ws.cell(row=i, column=j)
                            cell.number_format = num_fmt

                        # width estimation similar to above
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
                                max((disp_len(v) for v in df_[col]), default=0),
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
                                max((text_len(v) for v in df_[col]), default=0),
                            )
                            + 2
                        )
                        # If this is the vouchers column, center-align its cells (including header)
                        if col == "# of vouchers":
                            try:
                                for i in range(1, len(df_) + 2):
                                    cell = ws.cell(row=i, column=j)
                                    cell.alignment = Alignment(horizontal="center")
                            except Exception:
                                pass
                    ws.column_dimensions[col_letter].width = max_len
                # Make totals row distinct: bold with top border and preserve number formats
                top_side = Side(style="medium")
                for j in range(1, len(df_.columns) + 1):
                    cell = ws.cell(row=totals_row_num, column=j)
                    cell.font = Font(bold=True)
                    # Preserve number format in money columns
                    if ws.cell(row=2, column=j).number_format:
                        cell.number_format = ws.cell(row=2, column=j).number_format
                    # Apply top border
                    b = cell.border or Border()
                    cell.border = Border(
                        top=top_side, left=b.left, right=b.right, bottom=b.bottom
                    )

    money_columns = [
        "Total",
        "Current Period",
        "31-60 Days",
        "61-90 Days",
        "91 and Over",
    ]
    write_formatted_excel(df, out_path, money_columns)
    # Optional CSV: uncomment if needed
    # csv_path = os.path.join(out_dir, f"{base_name}_parsed.csv")
    # df.to_csv(csv_path, index=False)

    result = {"excel": out_path, "rows": len(df)}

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
