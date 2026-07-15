export type ConvertMode = "AR" | "AP";

const AR_MONEY = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;
const AP_MONEY = ["Total", "Current Period", "31-60 Days", "61-90 Days", "91 and Over"] as const;

function totalsKey(mode: ConvertMode): "Customer ID" | "Vendor ID" {
	return mode === "AR" ? "Customer ID" : "Vendor ID";
}

export function isTotalsRow(row: Record<string, unknown>, mode: ConvertMode): boolean {
	return row[totalsKey(mode)] === "Totals";
}

export function moneyColumns(mode: ConvertMode): readonly string[] {
	return mode === "AR" ? AR_MONEY : AP_MONEY;
}

/** Data rows capped at maxData; totals row always included when present. */
export function previewWithTotals(
	rows: Record<string, unknown>[],
	mode: ConvertMode,
	maxData = 500,
): Record<string, unknown>[] {
	if (!rows.length) return [];
	const key = totalsKey(mode);
	const last = rows[rows.length - 1];
	if (last[key] !== "Totals") return rows.slice(0, maxData + 1);
	const data = rows.slice(0, -1);
	return [...data.slice(0, maxData), last];
}

export function formatMoney(n: number): string {
	return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}

export function formatCell(
	col: string,
	val: unknown,
	row: Record<string, unknown>,
	mode: ConvertMode,
): string {
	if (val == null || val === "") return "";
	if (moneyColumns(mode).includes(col) && typeof val === "number") {
		return formatMoney(val);
	}
	if (mode === "AR" && isTotalsRow(row, mode) && col === "Date") {
		const n = typeof val === "number" ? val : Number(String(val).replace(/[,$]/g, ""));
		if (!Number.isNaN(n) && String(val).trim() !== "") return formatMoney(n);
	}
	return String(val);
}
