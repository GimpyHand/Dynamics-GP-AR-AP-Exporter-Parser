import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const path =
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));

const FOOTER = { "0-30": 380, "31-45": 434, "45-60": 489, "60-90": 543, "91+": 597 };
const order = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;
const xs = order.map((k) => FOOTER[k as keyof typeof FOOTER]);
const bounds = [xs[0]! - 30];
for (let i = 0; i < xs.length - 1; i++) bounds.push((xs[i]! + xs[i + 1]!) / 2);
bounds.push(xs[4]! + 30);

function bucketBoundsFirst(x: number): (typeof order)[number] {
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

function bucketNearest(x: number): (typeof order)[number] {
	let best = order[0]!;
	let bd = Infinity;
	for (const [lbl, c] of Object.entries(FOOTER)) {
		const d = Math.abs(c - x);
		if (d < bd) {
			bd = d;
			best = lbl as (typeof order)[number];
		}
	}
	return best;
}

const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
const fullMoney = new RegExp(`^${moneyRe.source}$`);
const dateRe = /(?:\d{4}[-\/]\d{2}[-\/]\d{2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/;
const docidRe = /^[A-Z0-9\-_]{2,}/;

function parseMoney(s: string): number | null {
	const t = s.trim().replace(/[$,]/g, "").replace(/\(/g, "-").replace(/\)/g, "");
	const n = Number(t);
	return Number.isFinite(n) ? n : null;
}

function sumWith(bucketFn: (x: number) => (typeof order)[number]) {
	const sim = Object.fromEntries(order.map((c) => [c, 0])) as Record<(typeof order)[number], number>;
	for (const page of doc.pages) {
		for (const line of page.lines) {
			const t = line.text.trim();
			if (!docidRe.test(t.split(/\s+/)[0] ?? "")) continue;
			if (!dateRe.test(t)) continue;
			if (/^Totals:/i.test(t)) continue;
			const amounts: { text: string; x1: number }[] = [];
			for (const w of line.words) {
				if (fullMoney.test(w.text)) amounts.push({ text: w.text, x1: w.x1 });
			}
			if (amounts.length < 2) continue;
			const rest = amounts.slice(1).filter((s) => {
				const v = parseMoney(s.text);
				return v != null && v !== 0;
			});
			if (rest.length === 0) continue;
			const vals = rest.map((s) => parseMoney(s.text));
			if (vals.length >= 2 && vals.every((v) => v === vals[0])) {
				const v = vals[vals.length - 1]!;
				sim[bucketFn(rest[rest.length - 1]!.x1)] += v!;
			} else {
				for (const s of rest) {
					const v = parseMoney(s.text)!;
					sim[bucketFn(s.x1)] += v;
				}
			}
		}
	}
	return sim;
}

const target = {
	"0-30": 1312106.64,
	"31-45": 172462.05,
	"45-60": -40702.68,
	"60-90": 132744.76,
	"91+": -97819.3,
};

const parsed = parseArDocument(doc, { fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf" });
const data = parsed.filter((r) => r["Customer ID"] !== "Totals");

console.log("=== Current parser ===");
for (const c of order) {
	const v = data.reduce((s, r) => s + (r[c] ?? 0), 0);
	console.log(c, v.toFixed(2), "delta", (v - target[c]).toFixed(2));
}

console.log("\n=== Footer centers + bounds-first (legacy) ===");
const bf = sumWith(bucketBoundsFirst);
for (const c of order) console.log(c, bf[c].toFixed(2), "delta", (bf[c] - target[c]).toFixed(2));

console.log("\n=== Footer centers + nearest (current ar.ts style) ===");
const bn = sumWith(bucketNearest);
for (const c of order) console.log(c, bn[c].toFixed(2), "delta", (bn[c] - target[c]).toFixed(2));

// x positions where bounds vs nearest disagree
let disagree = 0;
let amtShift = 0;
for (let x = 300; x <= 620; x += 1) {
	const b = bucketBoundsFirst(x);
	const n = bucketNearest(x);
	if (b !== n) {
		disagree++;
		if (x >= 380 && x <= 500) console.log("x", x, "bounds", b, "nearest", n);
	}
}
console.log("\nDisagree count", disagree, "of", 620 - 300);
