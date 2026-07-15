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

function bucketFooter(x: number): (typeof order)[number] {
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
const fullMoney = new RegExp(`^${moneyRe.source}$`);

function parseMoney(s: string): number {
	return Number(s.replace(/[$,]/g, "").replace(/\(/g, "-").replace(/\)/g, ""));
}

function footerAssign(words: { text: string; x0: number; x1: number }[], docType: string) {
	const amounts = words.filter((w) => fullMoney.test(w.text));
	if (amounts.length < 2) return null;
	const rest = amounts.slice(1).filter((w) => parseMoney(w.text) !== 0);
	if (!rest.length) return null;
	const vals = rest.map((w) => parseMoney(w.text));
	const out = Object.fromEntries(order.map((c) => [c, 0])) as Record<(typeof order)[number], number>;
	if (vals.length >= 2 && vals.every((v) => v === vals[0])) {
		const w = rest[rest.length - 1]!;
		out[bucketFooter(w.x1)] = vals[0]!;
		return out;
	}
	for (const w of rest) {
		const b = bucketFooter(w.x1);
		if (!out[b]) out[b] = parseMoney(w.text);
	}
	return out;
}

const rows = parseArDocument(doc, { fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf" }).filter(
	(r) => r["Customer ID"] !== "Totals",
);

const lineByDoc = new Map<string, { words: { text: string; x0: number; x1: number }[]; text: string }>();
for (const page of doc.pages) {
	for (const line of page.lines) {
		const docNum = line.text.trim().split(/\s+/)[0];
		if (docNum && /^[A-Z0-9]/.test(docNum)) lineByDoc.set(docNum, line);
	}
}

type Shift = { doc: string; type: string; amt: number; from: string; to: string };
const shifts: Shift[] = [];

for (const row of rows) {
	const got = order.find((c) => row[c] != null && row[c] !== 0);
	if (!got) continue;
	const line = lineByDoc.get(row["Document Number"]);
	if (!line) continue;
	const wantCols = footerAssign(line.words, row.Type);
	if (!wantCols) continue;
	const want = order.find((c) => wantCols[c] !== 0);
	if (!want || got === want) continue;
	shifts.push({
		doc: row["Document Number"],
		type: row.Type,
		amt: row[got]!,
		from: got,
		to: want,
	});
}

const byShift = new Map<string, number>();
for (const s of shifts) {
	const k = `${s.from} -> ${s.to}`;
	byShift.set(k, (byShift.get(k) ?? 0) + s.amt);
}
console.log("Shift totals (current -> footer-x):");
for (const [k, v] of [...byShift.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))) {
	console.log(k, v.toFixed(2));
}
shifts.sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt));
console.log("\nTop 20:");
for (const s of shifts.slice(0, 20)) {
	console.log(s.doc, s.type, s.amt.toFixed(2), s.from, "->", s.to);
}
