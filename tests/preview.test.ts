import { describe, expect, test } from "bun:test";
import { formatCell, previewWithTotals } from "../src/lib/parse/preview";

describe("previewWithTotals", () => {
	test("always includes totals row when truncated", () => {
		const data = Array.from({ length: 60 }, (_, i) => ({
			"Customer ID": `C${i}`,
			Total: i,
		}));
		data.push({ "Customer ID": "Totals", Total: 100 });
		const preview = previewWithTotals(data, "AR", 49);
		expect(preview).toHaveLength(50);
		expect(preview[49]["Customer ID"]).toBe("Totals");
	});
});

describe("formatCell", () => {
	test("formats money and AR grand total in Date", () => {
		const row = { "Customer ID": "Totals", Date: "1234.5", "0-30": 100 };
		expect(formatCell("0-30", 100, row, "AR")).toBe("$100.00");
		expect(formatCell("Date", "1234.5", row, "AR")).toBe("$1,234.50");
	});
});
