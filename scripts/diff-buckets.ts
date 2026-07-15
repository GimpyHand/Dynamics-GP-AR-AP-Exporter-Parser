import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const path =
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));

const FOOTER: Record<string, number> = {
	"0-30": 380,
	"31-45": 434,
	"45-60": 489,
	"60-90": 543,
	"91+": 597,
};
const order = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;
const xs = order.map((k) => FOOTER[k]);
const bounds = [xs[0]! - 30];
for (let i = 0; i < xs.length - 1; i++) bounds.push((xs[i]! + xs[i + 1]!) / 2);
bounds.push(xs[4]! + 30);

function bucketForFooter(x: number): (typeof order)[number] {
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

// Find Grand Totals line
for (const page of doc.pages) {
	for (const line of page.lines) {
		if (/Grand Totals/i.test(line.text)) {
			console.log("Grand Totals line:", line.text.slice(0, 120));
			const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
			for (const w of line.words) {
				if (moneyRe.test(w.text))
					console.log(" ", w.text, "x0", w.x0.toFixed(1), "x1", w.x1.toFixed(1));
			}
		}
	}
}

const rows = parseArDocument(doc, { fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf" });
const data = rows.filter((r) => r["Customer ID"] !== "Totals");

// For each row find which bucket has the amount
const target = {
	"0-30": 1312106.64,
	"31-45": 172462.05,
	"45-60": -40702.68,
	"60-90": 132744.76,
	"91+": -97819.3,
};

function rowBucket(r: (typeof data)[0]): (typeof order)[number] | null {
	for (const c of order) {
		const v = r[c];
		if (v != null && v !== 0) return c;
	}
	return null;
}

// Compare parsed bucket vs what footer x would assign - need raw line words
const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;

type Mis = { doc: string; type: string; got: string; want: string; amt: number };
const mismatches: Mis[] = [];

for (const page of doc.pages) {
	for (const line of page.lines) {
		const t = line.text.trim();
		const toks = t.split(/\s+/);
		if (!toks[0] || !/^[A-Z0-9]/.test(toks[0])) continue;
		if (!/\d{4}[-\/]\d{2}[-\/]\d{2}|\d{1,2}[-\/]\d{1,2}/.test(t)) continue;
		const docNum = toks[0];
		const row = data.find((r) => r["Document Number"] === docNum);
		if (!row) continue;
		const got = rowBucket(row);
		if (!got) continue;

		// get aging x1 from amounts (skip first)
		const amounts: { text: string; x1: number }[] = [];
		for (const w of line.words) {
			if (moneyRe.test(w.text)) amounts.push({ text: w.text, x1: w.x1 });
		}
		if (amounts.length < 2) continue;
		const rest = amounts.slice(1);
		const vals = rest.map((a) => a.text);
		let agingX = rest[rest.length - 1]!.x1;
		// duplicate same values -> rightmost
		const parsedVals = vals.map((v) =>
			Number(v.replace(/[$,()]/g, "").replace(/\(/, "-")),
		);
		if (parsedVals.length >= 2 && parsedVals.every((v) => v === parsedVals[0])) {
			agingX = rest[rest.length - 1]!.x1;
		}
		const want = bucketForFooter(agingX);
		const amt =
			row[got] ??
			Object.values(row).find((v) => typeof v === "number" && v !== 0) ??
			0;
		if (got !== want && typeof amt === "number") {
			mismatches.push({
				doc: docNum,
				type: row.Type,
				got,
				want,
				amt: amt as number,
			});
		}
	}
}

const byShift = new Map<string, number>();
for (const m of mismatches) {
	const k = `${m.got} -> ${m.want}`;
	byShift.set(k, (byShift.get(k) ?? 0) + m.amt);
}
console.log("\nBucket shift totals (parsed -> footer-x):");
for (const [k, v] of [...byShift.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))) {
	console.log(k, v.toFixed(2));
}
console.log("mismatch count", mismatches.length);

// Top individual mismatches
mismatches.sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt));
console.log("\nTop 15 mismatches:");
for (const m of mismatches.slice(0, 15)) {
	console.log(m.doc, m.type, m.amt.toFixed(2), m.got, "->", m.want);
}
