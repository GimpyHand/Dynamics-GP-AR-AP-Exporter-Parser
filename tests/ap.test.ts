import { describe, expect, test } from "bun:test";
import { parseApFromText, appendApTotals, parseMoney } from "../src/lib/parse/ap";

describe("parseMoney", () => {
	test("parses currency and negatives", () => {
		expect(parseMoney("$1,234.56")).toBe(1234.56);
		expect(parseMoney("(100.00)")).toBe(-100);
		expect(parseMoney("-")).toBeNull();
		expect(parseMoney("")).toBeNull();
	});
});

describe("parseApFromText", () => {
	test("parses vendor + vouchers lines", () => {
		const text = `
Aged AP Trial Balance
Page: 1
Vendor ID: V100  Name: Acme Parts Inc  Class ID: VEN  Payment Method: CHECK
Voucher(s): 3  Aged Totals: $1,500.00 $500.00 $400.00 $300.00 $300.00
Vendor ID: V200  Name: Beta Supply  Class ID: VEN  Payment Method: EFT
Voucher(s): 1  Aged Totals: 250.00 250.00 0.00 0.00 0.00
`;
		const rows = parseApFromText(text);
		expect(rows.length).toBe(3); // 2 vendors + totals
		expect(rows[0]["Vendor ID"]).toBe("V100");
		expect(rows[0].Name).toBe("Acme Parts Inc");
		expect(rows[0]["# of vouchers"]).toBe(3);
		expect(rows[0].Total).toBe(1500);
		expect(rows[0]["Current Period"]).toBe(500);
		expect(rows[1]["Vendor ID"]).toBe("V200");
		expect(rows[2]["Vendor ID"]).toBe("Totals");
		expect(rows[2].Total).toBe(1750);
	});
});

describe("appendApTotals", () => {
	test("empty stays empty", () => {
		expect(appendApTotals([])).toEqual([]);
	});
});
