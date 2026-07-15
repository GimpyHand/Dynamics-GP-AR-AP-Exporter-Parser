import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const path = process.argv[2] ?? "/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));

if (process.argv.includes("--page13")) {
	for (const page of doc.pages.filter((p) => p.pageNumber === 13)) {
		for (const line of page.lines) {
			if (/^EWQ|^L\d|Totals:/.test(line.text.trim())) console.log(line.text.slice(0, 120));
		}
	}
	process.exit(0);
}

const rows = parseArDocument(doc, { fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf" });
const data = rows.filter((r) => r["Customer ID"] !== "Totals");
const totals = rows.find((r) => r["Customer ID"] === "Totals")!;
const money = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;

console.log("rows", data.length);
for (const col of money) {
	let sum = 0;
	let n = 0;
	for (const r of data) {
		if (r[col] != null) {
			sum += r[col]!;
			n++;
		}
	}
	console.log(col, "count", n, "sum", sum.toFixed(2), "totals", totals[col]);
}

const multi = data.filter((r) => money.filter((c) => r[c] != null && r[c] !== 0).length > 1);
console.log("multi-bucket rows", multi.length);
