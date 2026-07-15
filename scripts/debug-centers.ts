import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";

const path =
	process.argv[2] ??
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));

const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;

function collectSpans(words: { text: string; xc: number }[]) {
	const spans: [string, number][] = [];
	for (const w of words) {
		const h = w.text.match(/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/);
		if (h) {
			let second = h[2];
			if (w.text.includes(".00-$") && !second.startsWith("-") && !second.startsWith("(")) {
				second = `-${second}`;
			}
			spans.push([h[1], w.xc]);
			spans.push([second, w.xc]);
			continue;
		}
		if (moneyRe.test(w.text)) spans.push([w.text, w.xc]);
	}
	return spans;
}

function median(vals: number[]) {
	const s = [...vals].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const order = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;

for (const page of doc.pages) {
	const acc: Record<(typeof order)[number], number[]> = {
		"0-30": [],
		"31-45": [],
		"45-60": [],
		"60-90": [],
		"91+": [],
	};
	for (const line of page.lines) {
		if (!/^Totals:/i.test(line.text.trim())) continue;
		const spans = collectSpans(line.words);
		if (spans.length >= 6) {
			for (let i = 0; i < 5; i++) acc[order[i]].push(spans[i + 1][1]);
		}
	}
	const centers: Record<string, number> = {};
	for (const k of order) {
		if (acc[k].length) centers[k] = median(acc[k]);
	}
	if (Object.keys(centers).length >= 2) {
		const items = order
			.filter((l) => centers[l] != null)
			.map((l) => [l, centers[l]!] as const)
			.sort((a, b) => a[1] - b[1]);
		const xs = items.map(([, x]) => x);
		const mids = xs.slice(0, -1).map((a, i) => (a + xs[i + 1]!) / 2);
		const bounds = [xs[0]! - 30, ...mids, xs[xs.length - 1]! + 30];
		const bucketBounds = items.map(([lbl], i) => [lbl, [bounds[i]!, bounds[i + 1]!]] as const);
		for (const xc of [448, 439, 434, 335, 357]) {
			for (const [lbl, [L, R]] of bucketBounds) {
				if (L <= xc && xc <= R) {
					console.log("  x", xc, "->", lbl, `[${L.toFixed(0)},${R.toFixed(0)}]`);
					break;
				}
			}
		}
		console.log("page", page.pageNumber, centers, "totals lines", acc["0-30"].length);
	}
}
