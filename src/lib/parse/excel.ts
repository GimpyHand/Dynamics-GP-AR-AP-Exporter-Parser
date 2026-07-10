import * as XLSX from "xlsx";
import type { ApRow } from "./ap";
import type { ArRow, ArReviewRow } from "./ar";

const AP_MONEY = ["Total", "Current Period", "31-60 Days", "61-90 Days", "91 and Over"];
const AR_MONEY = ["0-30", "31-45", "45-60", "60-90", "91+"];

function sheetFromRows(rows: Record<string, unknown>[], sheetName: string): XLSX.WorkSheet {
	const ws = XLSX.utils.json_to_sheet(rows);
	const cols = rows.length ? Object.keys(rows[0]) : [];
	ws["!cols"] = cols.map((col) => {
		let max = col.length;
		for (const r of rows) {
			const v = r[col];
			const s = v == null ? "" : String(v);
			if (s.length > max) max = s.length;
		}
		return { wch: Math.min(Math.max(max + 2, 10), 60) };
	});
	return ws;
}

function applyMoneyFormats(ws: XLSX.WorkSheet, rows: Record<string, unknown>[], moneyCols: string[]) {
	if (!rows.length) return;
	const cols = Object.keys(rows[0]);
	const moneyIdx = new Set(moneyCols.map((c) => cols.indexOf(c)).filter((i) => i >= 0));
	const range = XLSX.utils.decode_range(ws["!ref"] || "A1");
	for (let R = range.s.r + 1; R <= range.e.r; R++) {
		for (const C of moneyIdx) {
			const addr = XLSX.utils.encode_cell({ r: R, c: C });
			const cell = ws[addr];
			if (cell && typeof cell.v === "number") {
				cell.z = '$#,##0.00;[Red]-$#,##0.00';
				cell.t = "n";
			}
		}
	}
}

export function buildApWorkbook(rows: ApRow[]): ArrayBuffer {
	const wb = XLSX.utils.book_new();
	const data = rows as unknown as Record<string, unknown>[];
	const ws = sheetFromRows(data, "Sheet1");
	applyMoneyFormats(ws, data, AP_MONEY);
	XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
	return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

export function buildArWorkbook(parsed: ArRow[], review: ArReviewRow[]): ArrayBuffer {
	const wb = XLSX.utils.book_new();
	const parsedData = parsed as unknown as Record<string, unknown>[];
	const wsParsed = sheetFromRows(parsedData, "Parsed");
	applyMoneyFormats(wsParsed, parsedData, AR_MONEY);
	XLSX.utils.book_append_sheet(wb, wsParsed, "Parsed");

	if (review.length) {
		const reviewData = review as unknown as Record<string, unknown>[];
		const wsReview = sheetFromRows(reviewData, "Review");
		applyMoneyFormats(wsReview, reviewData, AR_MONEY);
		XLSX.utils.book_append_sheet(wb, wsReview, "Review");
	}

	return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

export function outputFileName(originalName: string, _mode: "AR" | "AP"): string {
	const base = originalName.replace(/\.pdf$/i, "");
	return `${base}_Parsed.xlsx`;
}
