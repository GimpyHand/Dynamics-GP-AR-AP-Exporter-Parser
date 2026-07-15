import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";

const path =
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));
const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;

for (const pmt of process.argv.slice(2).length
	? process.argv.slice(3)
	: ["PMT00246491", "PMT00246247", "PMT00241731", "PMT00245800"]) {
	for (const page of doc.pages) {
		for (const line of page.lines) {
			if (!line.text.includes(pmt)) continue;
			console.log("\n", pmt, "page", page.pageNumber, line.text);
			for (const w of line.words) {
				if (moneyRe.test(w.text))
					console.log(" ", w.text, "x0", w.x0.toFixed(1), "x1", w.x1.toFixed(1));
			}
		}
	}
}
