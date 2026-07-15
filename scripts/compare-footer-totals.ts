import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const path =
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));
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
) as Record<(typeof cols)[number], number>;

console.log("Column deltas (parsed - footer):");
for (const c of cols) {
	console.log(c, (parsed[c] - target[c]).toFixed(2));
}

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
const parsedMap = new Map(data.map((r) => [r["Document Number"], r]));

const mis: {
	docId: string;
	type: string;
	amt: number;
	got: string;
	want: string;
	x: string;
}[] = [];

for (const page of doc.pages) {
	for (const line of page.lines) {
		const t = line.text.trim();
		if (!moneyRe.test(t) || !/^[A-Z0-9]/.test(t)) continue;
		const docId = t.split(/\s+/)[0]!;
		const row = parsedMap.get(docId);
		if (!row) continue;
		const got = cols.find((c) => row[c] != null && row[c] !== 0);
		if (!got) continue;
		const amt = row[got] ?? 0;
		const agingWords = line.words.filter((w) => {
			if (!moneyRe.test(w.text)) return false;
			const s = w.text.replace(/[$,()]/g, "");
			const n = Number(s.startsWith("-") ? s : s);
			return Number.isFinite(n) && n !== 0;
		});
		if (agingWords.length === 0) continue;
		const aging = agingWords[agingWords.length - 1]!;
		const want = bucketForFooter(aging.x1);
		if (got !== want && Math.abs(amt) > 50) {
			mis.push({
				docId,
				type: row.Type,
				amt,
				got,
				want,
				x: aging.x1.toFixed(1),
			});
		}
	}
}

mis.sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt));
console.log("\nMisassignments vs footer x (all types):", mis.length);
const byShift = new Map<string, { count: number; sum: number }>();
for (const m of mis) {
	const k = `${m.got}->${m.want}`;
	const cur = byShift.get(k) ?? { count: 0, sum: 0 };
	cur.count++;
	cur.sum += m.amt;
	byShift.set(k, cur);
}
for (const [k, v] of [...byShift.entries()].sort((a, b) => Math.abs(b[1].sum) - Math.abs(a[1].sum))) {
	console.log(k, "count", v.count, "sum", v.sum.toFixed(2));
}
console.log("\nTop rows:");
for (const m of mis.slice(0, 25)) {
	console.log(m.docId, m.type, m.amt.toFixed(2), m.got, "->", m.want, "x" + m.x);
}
