import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const doc = await extractPdf(
	new Uint8Array(
		readFileSync(
			"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf",
		),
	),
);
const rows = parseArDocument(doc, {
	fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf",
});
const data = rows.filter((r) => r["Customer ID"] !== "Totals");
const cols = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;

function parseMoney(s: string): number | null {
	const t = s.trim().replace(/[$,]/g, "");
	if (!t || t === "-") return null;
	const neg = t.startsWith("(") && t.endsWith(")");
	const n = Number(neg ? `-${t.slice(1, -1)}` : t);
	return Number.isFinite(n) ? n : null;
}

function collectAmountSpans(
	words: { text: string; x1: number }[],
	splitHyphen: boolean,
): [string, number][] {
	const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
	const hyphenRe =
		/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/;
	const spans: [string, number][] = [];
	for (const w of words) {
		const h = splitHyphen && hyphenRe.exec(w.text);
		if (h) {
			let s2 = h[2];
			if (w.text.includes(".00-$") && !s2.startsWith("-")) s2 = `-${s2}`;
			spans.push([h[1], w.x1]);
			spans.push([s2, w.x1]);
			continue;
		}
		if (moneyRe.test(w.text) || hyphenRe.test(w.text)) spans.push([w.text, w.x1]);
	}
	return spans;
}

function pdfBuckets(line: { words: { text: string; x1: number }[] }): number[] | null {
	const spans = collectAmountSpans(line.words, false);
	if (spans.length >= 6) {
		return cols.map((_, i) => parseMoney(spans[i + 1][0]) ?? 0);
	}
	if (spans.length === 5) {
		return [
			parseMoney(spans[1][0]) ?? 0,
			parseMoney(spans[2][0]) ?? 0,
			parseMoney(spans[3][0]) ?? 0,
			parseMoney(spans[4][0]) ?? 0,
			0,
		];
	}
	return null;
}

function parseHyphenVal(s: string): number {
	const h = s.match(/^(\$?\d[\d,]*\.\d{2})-(-?\$?\d[\d,]*\.\d{2})$/);
	if (h) {
		let s2 = h[2];
		if (s.includes(".00-$") && !s2.startsWith("-")) s2 = `-${s2}`;
		return (parseMoney(h[1]) ?? 0) + (parseMoney(s2) ?? 0);
	}
	return parseMoney(s) ?? 0;
}

function pdfBucketsFixed(line: { words: { text: string; x1: number }[] }): number[] | null {
	const spans = collectAmountSpans(line.words, false);
	if (spans.length >= 6) {
		return cols.map((_, i) => parseHyphenVal(spans[i + 1][0]));
	}
	if (spans.length === 5) {
		return [
			parseHyphenVal(spans[1][0]),
			parseHyphenVal(spans[2][0]),
			parseHyphenVal(spans[3][0]),
			parseHyphenVal(spans[4][0]),
			0,
		];
	}
	return null;
}

let custId = "";
const pdfByCust = new Map<string, number[]>();
const custHeaderRe = /^([A-Z0-9][A-Z0-9\-_]{1,})\s{2,}/;

for (const page of doc.pages) {
	for (const line of page.lines) {
		const t = line.text.trim();
		const m = custHeaderRe.exec(t);
		if (m && !/^Totals:/i.test(t) && !/\b(SLS|PMT|INV|CM)\b/.test(t)) {
			custId = m[1];
		}
		if (/^Totals:/i.test(t) && custId) {
			const b = pdfBucketsFixed(line);
			if (b) pdfByCust.set(custId, b);
			custId = "";
		}
	}
}

const parsedByCust = new Map<string, number[]>();
for (const r of data) {
	const id = r["Customer ID"] ?? "?";
	const cur = parsedByCust.get(id) ?? [0, 0, 0, 0, 0];
	cols.forEach((c, i) => {
		cur[i] += r[c] ?? 0;
	});
	parsedByCust.set(id, cur);
}

const pdfSum = [0, 0, 0, 0, 0];
const parSum = [0, 0, 0, 0, 0];
for (const [, b] of pdfByCust) {
	for (let i = 0; i < 5; i++) pdfSum[i] += b[i];
}
for (const [, b] of parsedByCust) {
	for (let i = 0; i < 5; i++) parSum[i] += b[i];
}

console.log("Per-customer reconcile totals:");
for (let i = 0; i < 5; i++) {
	console.log(cols[i], "pdf", pdfSum[i].toFixed(2), "parsed", parSum[i].toFixed(2));
}

const diffs: { id: string; col: string; pdf: number; parsed: number }[] = [];
for (const [id, pdfB] of pdfByCust) {
	const p = parsedByCust.get(id);
	if (!p) continue;
	for (let i = 0; i < 5; i++) {
		if (Math.abs(pdfB[i] - p[i]) > 1) {
			diffs.push({ id, col: cols[i], pdf: pdfB[i], parsed: p[i] });
		}
	}
}
diffs.sort((a, b) => Math.abs(b.pdf - b.parsed) - Math.abs(a.pdf - a.parsed));
console.log("\nTop mismatches:");
for (const d of diffs.slice(0, 12)) {
	console.log(d.id, d.col, "pdf", d.pdf.toFixed(2), "parsed", d.parsed.toFixed(2));
}
