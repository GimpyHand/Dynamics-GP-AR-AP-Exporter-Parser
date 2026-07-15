import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const path =
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));

// Patch: force footer centers by prepending a synthetic Grand Totals line? 
// Instead manually sum what assign would produce using footer bounds + current row amounts

const rows = parseArDocument(doc, { fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf" });
const data = rows.filter((r) => r["Customer ID"] !== "Totals");
const cols = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;
const target = {
	"0-30": 1312106.64,
	"31-45": 172462.05,
	"45-60": -40702.68,
	"60-90": 132744.76,
	"91+": -97819.3,
};

const parsed = Object.fromEntries(
	cols.map((c) => [c, data.reduce((s, r) => s + (r[c] ?? 0), 0)]),
);

console.log("Current parsed vs footer:");
for (const c of cols) {
	console.log(c, parsed[c].toFixed(2), "target", target[c], "delta", (parsed[c] - target[c]).toFixed(2));
}

// Bucket shift analysis: for each row, if we moved amount from got to want, track delta
const FOOTER = { "0-30": 380, "31-45": 434, "45-60": 489, "60-90": 543, "91+": 597 };
const order = [...cols];
const xs = order.map((k) => FOOTER[k as keyof typeof FOOTER]);
const bounds = [xs[0]! - 30];
for (let i = 0; i < xs.length - 1; i++) bounds.push((xs[i]! + xs[i + 1]!) / 2);
bounds.push(xs[4]! + 30);

function bucketForFooter(x: number): (typeof cols)[number] {
	for (let i = 0; i < 5; i++) {
		if (x >= bounds[i]! && x <= bounds[i + 1]!) return order[i]!;
	}
	let best = order[0]!;
	let bd = Infinity;
	for (let i = 0; i < 5; i++) {
		const m = (bounds[i]! + bounds[i + 1]!) / 2;
		const d = Math.abs(m - x);
		if (d < bd) {
			bd = d;
			best = order[i]!;
		}
	}
	return best;
}

const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
const dateRe = /(?:\d{4}[-\/]\d{2}[-\/]\d{2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/;
const docidRe = /^[A-Z0-9\-_]{2,}/;

function collectAmountWords(words: { text: string; x0: number; x1: number }[]) {
	const spans: { text: string; x1: number }[] = [];
	for (const w of words) {
		const h = w.text.match(
			/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/,
		);
		if (h) {
			spans.push({ text: h[2], x1: w.x1 });
			continue;
		}
		if (moneyRe.test(w.text)) spans.push({ text: w.text, x1: w.x1 });
	}
	return spans;
}

function parseMoney(s: string): number | null {
	const t = s.trim().replace(/[$,]/g, "").replace(/\(/g, "-").replace(/\)/g, "");
	if (!t || t === "-") return null;
	const n = Number(t);
	return Number.isFinite(n) ? n : null;
}

// Re-simulate bucket assignment with footer centers only (legacy skip-first, x1, no PMT special)
const sim = Object.fromEntries(cols.map((c) => [c, 0])) as Record<(typeof cols)[number], number>;

for (const page of doc.pages) {
	for (const line of page.lines) {
		const t = line.text.trim();
		if (!docidRe.test(t.split(/\s+/)[0] ?? "")) continue;
		if (!dateRe.test(t)) continue;
		if (/^Totals:/i.test(t)) continue;
		const spans = collectAmountWords(line.words);
		if (spans.length < 2) continue;
		const rest = spans.slice(1).filter((s) => {
			const v = parseMoney(s.text);
			return v != null && v !== 0;
		});
		if (rest.length === 0) continue;
		// duplicate all-same: use rightmost
		const vals = rest.map((s) => parseMoney(s.text));
		let val: number;
		let x: number;
		if (vals.length >= 2 && vals.every((v) => v === vals[0])) {
			val = vals[vals.length - 1]!;
			x = rest[rest.length - 1]!.x1;
		} else {
			// assign each rest to bucket - take largest absolute?
			for (const s of rest) {
				const v = parseMoney(s.text)!;
				const b = bucketForFooter(s.x1);
				sim[b] += v;
			}
			continue;
		}
		const b = bucketForFooter(x);
		sim[b] += val!;
	}
}

console.log("\nSimulated footer-x assignment (simple):");
for (const c of cols) {
	console.log(c, sim[c].toFixed(2), "target", target[c], "delta", (sim[c] - target[c]).toFixed(2));
}
