import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as XLSX from "xlsx";

export type CorrectionsStore = {
	schema_version: number;
	entries: Record<string, { fix: Record<string, unknown> }>;
	by_doc_key: Record<string, { fix: Record<string, unknown> }>;
};

export function emptyCorrections(): CorrectionsStore {
	return { schema_version: 1, entries: {}, by_doc_key: {} };
}

export function correctionsPath(dataDir: string): string {
	return join(dataDir, "ar_corrections.json");
}

export function loadCorrections(dataDir: string): CorrectionsStore {
	const path = correctionsPath(dataDir);
	if (!existsSync(path)) return emptyCorrections();
	try {
		const data = JSON.parse(readFileSync(path, "utf8")) as CorrectionsStore;
		return {
			schema_version: data.schema_version ?? 1,
			entries: data.entries ?? {},
			by_doc_key: data.by_doc_key ?? {},
		};
	} catch {
		return emptyCorrections();
	}
}

export function saveCorrections(dataDir: string, data: CorrectionsStore): void {
	mkdirSync(dataDir, { recursive: true });
	writeFileSync(correctionsPath(dataDir), JSON.stringify(data, null, 2), "utf8");
}

export function rowSignature(
	docNo: unknown,
	dateStr: unknown,
	custId: unknown,
	rawline: unknown,
): string {
	const rawHash = createHash("sha1")
		.update(String(rawline || ""), "utf8")
		.digest("hex")
		.slice(0, 10);
	const key = `${docNo || ""}|${dateStr || ""}|${custId || ""}|${rawHash}`;
	return createHash("sha1").update(key, "utf8").digest("hex");
}

function normDate(d: unknown): string {
	const s = String(d || "").trim();
	const t = Date.parse(s);
	if (Number.isNaN(t)) return s;
	return new Date(t).toISOString().slice(0, 10);
}

export function buildDocKey(docNo: unknown, dateStr: unknown, custId: unknown): string {
	return `${String(docNo || "").trim()}|${normDate(dateStr)}|${String(custId || "").trim()}`;
}

const MONEY_FIX_COLS = new Set(["0-30", "31-45", "45-60", "60-90", "91+"]);

function parseMoneyLoose(val: unknown): unknown {
	if (val == null || val === "") return val;
	const n = Number(
		String(val).replace(/\(/g, "-").replace(/\)/g, "").replace(/\$/g, "").replace(/,/g, ""),
	);
	return Number.isFinite(n) ? n : val;
}

/** Ingest Review sheet from a reviewed workbook into corrections store. */
export function ingestReviewedXlsx(buf: ArrayBuffer | Uint8Array, store: CorrectionsStore): boolean {
	const wb = XLSX.read(buf, { type: "array" });
	if (!wb.SheetNames.includes("Review")) return false;
	const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.Review, {
		defval: "",
	});
	if (!rows.length) return false;

	const correctedCols = Object.keys(rows[0]).filter((c) => c.endsWith("_Corrected"));
	if (!correctedCols.length || !("Signature" in rows[0])) return false;

	let updated = false;
	for (const r of rows) {
		const sig = String(r.Signature || "").trim();
		if (!sig) continue;
		const fixes: Record<string, unknown> = {};
		for (const cc of correctedCols) {
			const base = cc.slice(0, -"_Corrected".length);
			let val = r[cc];
			if (val == null || val === "") continue;
			if (MONEY_FIX_COLS.has(base)) val = parseMoneyLoose(val);
			fixes[base] = val;
		}
		if (Object.keys(fixes).length) {
			store.entries[sig] = { fix: fixes };
			const dkey = buildDocKey(r["Document Number"], r.Date, r["Customer ID"]);
			if (dkey) store.by_doc_key[dkey] = { fix: fixes };
			updated = true;
		}
	}
	return updated;
}

export function ensureDataDir(dataDir: string): void {
	mkdirSync(dataDir, { recursive: true });
	mkdirSync(dirname(correctionsPath(dataDir)), { recursive: true });
}
