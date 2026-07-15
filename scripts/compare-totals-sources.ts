import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const path =
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));

const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
const fullMoney = new RegExp(`^${moneyRe.source}$`);
const hyphenRe =
	/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/;

function collectSpans(words: { text: string; x1: number }[]) {
	const spans: [string, number][] = [];
	for (const w of words) {
		const h = w.text.match(hyphenRe);
		if (h) {
			let second = h[2];
			if (w.text.includes(".00-$") && !second.startsWith("-") && !second.startsWith("(")) {
				second = `-${second}`;
			}
			spans.push([h[1], w.x1]);
			spans.push([second, w.x1]);
			continue;
		}
		if (fullMoney.test(w.text)) spans.push([w.text, w.x1]);
	}
	return spans;
}

function parseMoney(s: string): number {
	return Number(s.replace(/[$,]/g, "").replace(/\(/g, "-").replace(/\)/g, ""));
}

const order = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;

// Sum customer Totals lines (spans 1-5 = buckets)
const totalsFromPdf = Object.fromEntries(order.map((c) => [c, 0])) as Record<
	(typeof order)[number],
	number
>;

for (const page of doc.pages) {
	for (const line of page.lines) {
		if (!/^Totals:/i.test(line.text.trim())) continue;
		const spans = collectSpans(line.words);
		if (spans.length < 6) continue;
		for (let i = 0; i < 5; i++) totalsFromPdf[order[i]] += parseMoney(spans[i + 1]![0]);
	}
}

const rows = parseArDocument(doc, { fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf" }).filter(
	(r) => r["Customer ID"] !== "Totals",
);

const parsed = Object.fromEntries(order.map((c) => [c, 0])) as Record<(typeof order)[number], number>;
for (const r of rows) {
	for (const c of order) parsed[c] += r[c] ?? 0;
}

const footer = {
	"0-30": 1312106.64,
	"31-45": 172462.05,
	"45-60": -40702.68,
	"60-90": 132744.76,
	"91+": -97819.3,
};

console.log("Column            PDF Footer   Customer Totals   Parsed");
for (const c of order) {
	console.log(
		c.padEnd(8),
		footer[c].toFixed(2).padStart(14),
		totalsFromPdf[c].toFixed(2).padStart(18),
		parsed[c].toFixed(2).padStart(12),
	);
}
