import { describe, expect, test } from "bun:test";
import { appendArTotals, parseArDocument } from "../src/lib/parse/ar";
import { rowSignature, buildDocKey, emptyCorrections } from "../src/lib/parse/corrections";
import type { PdfDocument } from "../src/lib/parse/pdf";

function textDoc(text: string): PdfDocument {
	const lines = text
		.split("\n")
		.map((t, i) => ({
			top: 800 - i * 12,
			text: t.trim(),
			words: t
				.trim()
				.split(/\s+/)
				.filter(Boolean)
				.reduce(
					(acc, word, wi) => {
						const x0 = wi * 40;
						acc.push({
							text: word,
							x0,
							x1: x0 + word.length * 7,
							top: 800 - i * 12,
							xc: x0 + (word.length * 7) / 2,
						});
						return acc;
					},
					[] as Array<{ text: string; x0: number; x1: number; top: number; xc: number }>,
				),
		}))
		.filter((l) => l.text);
	return {
		pages: [{ pageNumber: 1, lines, text: lines.map((l) => l.text).join("\n") }],
	};
}

describe("corrections helpers", () => {
	test("signature stable", () => {
		const a = rowSignature("INV-1", "2025-01-01", "C1", "raw");
		const b = rowSignature("INV-1", "2025-01-01", "C1", "raw");
		expect(a).toBe(b);
		expect(buildDocKey("INV-1", "01/01/2025", "C1")).toContain("INV-1");
	});
});

describe("parseArDocument", () => {
	test("parses customer header and doc row with date-based bucket", () => {
		const doc = textDoc(`
CUST01    Acme Customer Corp
INV1001 Invoice 01/15/2025 $250.00
`);
		const { parsed, review } = parseArDocument(doc, {
			fileName: "April 30, 2025 Aged AR Listing.pdf",
			corrections: emptyCorrections(),
		});
		// last row is Totals
		const data = parsed.filter((r) => r["Customer ID"] !== "Totals");
		expect(data.length).toBeGreaterThanOrEqual(1);
		expect(data[0]["Document Number"]).toBe("INV1001");
		expect(data[0]["Customer ID"]).toBe("CUST01");
		expect(review.length).toBe(data.length);
	});
});

describe("appendArTotals", () => {
	test("sums money columns", () => {
		const out = appendArTotals([
			{
				"Customer ID": "A",
				"Customer Name": "A",
				"Document Number": "1",
				Type: "INV",
				Date: "2025-01-01",
				"0-30": 10,
				"31-45": 20,
				"45-60": null,
				"60-90": null,
				"91+": null,
				Page: 1,
			},
		]);
		expect(out).toHaveLength(2);
		expect(out[1]["Customer ID"]).toBe("Totals");
		expect(out[1]["0-30"]).toBe(10);
		expect(out[1]["31-45"]).toBe(20);
	});
});
