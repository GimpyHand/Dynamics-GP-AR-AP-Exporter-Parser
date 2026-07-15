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
const reportEnd = new Date("2025-11-30");
const cols = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;

function days(d: string) {
	const a = new Date(d);
	a.setHours(0, 0, 0, 0);
	const b = new Date(reportEnd);
	b.setHours(0, 0, 0, 0);
	return Math.round((b.getTime() - a.getTime()) / 86400000);
}
function byDate(d: number) {
	if (d <= 30) return "0-30";
	if (d <= 45) return "31-45";
	if (d <= 60) return "45-60";
	if (d <= 90) return "60-90";
	return "91+";
}

for (const [from, to] of [
	["31-45", "45-60"],
	["45-60", "31-45"],
	["31-45", "0-30"],
	["45-60", "0-30"],
	["31-45", "91+"],
] as const) {
	const mis = data.filter((r) => {
		const got = cols.find((c) => r[c] != null && r[c] !== 0);
		return got === from && byDate(days(r.Date)) === to;
	});
	const sum = mis.reduce((s, r) => s + (r[from] ?? 0), 0);
	if (mis.length) console.log(`assigned ${from} but date ${to}:`, mis.length, "sum", sum.toFixed(2));
}

for (const c of cols) {
	console.log(
		c,
		"parsed",
		data.reduce((s, r) => s + (r[c] ?? 0), 0).toFixed(2),
	);
}
