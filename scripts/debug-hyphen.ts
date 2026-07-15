import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";

const doc = await extractPdf(
	new Uint8Array(
		readFileSync(
			"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf",
		),
	),
);

const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
const hyphenRe =
	/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/;

function collect(words: { text: string; x1: number }[], splitHyphen: boolean) {
	const spans: [string, number][] = [];
	for (const w of words) {
		const h = splitHyphen && hyphenRe.exec(w.text);
		if (h) {
			spans.push([h[1], w.x1]);
			spans.push([h[2], w.x1]);
			continue;
		}
		if (moneyRe.test(w.text) || hyphenRe.test(w.text)) spans.push([w.text, w.x1]);
	}
	return spans;
}

for (const page of doc.pages) {
	for (const line of page.lines) {
		if (!line.text.includes("112,706") && !line.text.includes("74,312")) continue;
		console.log(line.text.trim());
		console.log(
			"  split:",
			collect(line.words, true).map(([t, x]) => `${t}@${x.toFixed(1)}`),
		);
		console.log(
			"  nosplit:",
			collect(line.words, false).map(([t, x]) => `${t}@${x.toFixed(1)}`),
		);
	}
}
