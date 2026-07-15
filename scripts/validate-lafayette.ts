import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const path =
	process.argv[2] ??
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));

function parseMoney(s: string): number | null {
	const t = s.trim().replace(/[$,]/g, "");
	if (!t || t === "-") return null;
	const neg = t.startsWith("(") && t.endsWith(")");
	const n = Number(neg ? `-${t.slice(1, -1)}` : t);
	return Number.isFinite(n) ? n : null;
}

function collectSpans(words: { text: string; xc: number; x0?: number; x1?: number }[]) {
	const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
	const spans: [string, number][] = [];
	for (const w of words) {
		const hyphen = w.text.match(/^(\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2})$/);
		if (hyphen) {
			spans.push([hyphen[1], w.xc]);
			spans.push([hyphen[2], w.xc]);
			continue;
		}
		if (moneyRe.test(w.text)) spans.push([w.text, w.xc]);
	}
	return spans;
}

const pdfTotals = [0, 0, 0, 0, 0];
let pdfLines = 0;
for (const page of doc.pages) {
	for (const line of page.lines) {
		if (!/^Totals:/i.test(line.text.trim())) continue;
		const spans = collectSpans(line.words);
		if (spans.length < 6) continue;
		pdfLines++;
		for (let i = 0; i < 5; i++) {
			pdfTotals[i] += parseMoney(spans[i + 1][0]) ?? 0;
		}
	}
}

const rows = parseArDocument(doc, { fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf" });
const data = rows.filter((r) => r["Customer ID"] !== "Totals");
const cols = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;
const parsed = cols.map((c) => data.reduce((s, r) => s + (r[c] ?? 0), 0));

console.log("PDF customer Totals lines:", pdfLines);
console.log("Compare bucket sums (PDF subtotals vs parsed):");
for (let i = 0; i < 5; i++) {
	console.log(cols[i], "pdf", pdfTotals[i].toFixed(2), "parsed", parsed[i].toFixed(2));
}

const checks = [
	["L78881", "0-30", 11500.64],
	["L78583", "31-45", 4509.65],
	["L78082", "91+", 4882.18],
];
for (const [doc, col, amt] of checks) {
	const r = data.find((x) => x["Document Number"] === doc);
	console.log(doc, "expect", col, amt, "got", r);
}
