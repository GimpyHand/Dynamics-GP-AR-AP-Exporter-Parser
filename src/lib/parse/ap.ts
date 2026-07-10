import type { PdfDocument } from "./pdf";

export type ApRow = {
	"Vendor ID": string;
	Name: string;
	"Payment Method": string;
	"# of vouchers": number | null;
	Total: number | null;
	"Current Period": number | null;
	"31-60 Days": number | null;
	"61-90 Days": number | null;
	"91 and Over": number | null;
};

const vendorLineRe =
	/Vendor\s*ID\s*:\s*(?<vid>\S+)\s+Name\s*:\s*(?<name>.+?)\s+Class\s*ID\s*:\s*\S+\s+Payment\s*Method\s*:\s*(?<pm>.*)$/i;

const vouchersLineRe =
	/Voucher\(s\)\s*:\s*(?<count>\d+)\s+Aged\s+Totals\s*:\s*(?<due>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)\s+(?<current>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)\s+(?<d31_60>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)\s+(?<d61_90>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)\s+(?<d91p>\(?-?\$?[\d,]+(?:\.[0-9]{2})?\)?)$/i;

const footerMarkers =
	/^(?:report|batch|company)\s+total|^grand\s+total|^page\s+\d+|^totals?:|^====|^----|^subtotals?/i;

const nonDataLineMarkers =
	/(Aged\s*AP|Accounts\s*Payable|Page:|User ID:|User Date:|Ranges:|Exclude:|Currency:|Functional:|====|----)/i;

const splitRe = /\s{2,}/;

function isAmountToken(tok: string): boolean {
	const t = (tok || "").trim();
	if (t === "") return false;
	if (t === "-") return true;
	return /^\(?-?\$?[0-9,]+(?:\.[0-9]{2})?\)?$/.test(t);
}

export function parseMoney(x: unknown): number | null {
	if (x == null) return null;
	const s = String(x).trim();
	if (s === "" || s === "-") return null;
	const s2 = s.replace(/\$/g, "").replace(/,/g, "").replace(/\(/g, "-").replace(/\)/g, "");
	const n = Number(s2);
	return Number.isFinite(n) ? n : null;
}

function parseIntToken(x: unknown): number | null {
	if (x == null) return null;
	const s = String(x).trim();
	if (s === "" || s === "-") return null;
	const n = Number(s.replace(/,/g, ""));
	return Number.isFinite(n) ? Math.trunc(n) : null;
}

function mapRow(parts: string[]): ApRow | null {
	if (parts.length < 6) return null;

	let trailing = 0;
	for (let i = parts.length - 1; i >= 0; i--) {
		if (isAmountToken(parts[i])) trailing++;
		else break;
	}
	if (trailing < 4) return null;

	const idxLast = parts.length - 1;
	const aging91 = idxLast;
	const aging61 = idxLast - 1;
	const aging31 = idxLast - 2;
	const currentIdx = idxLast - 3;
	const totalIdx = currentIdx - 1 >= 0 ? currentIdx - 1 : null;

	let vouchersIdx: number | null = null;
	const searchStart = totalIdx != null ? totalIdx - 1 : currentIdx - 1;
	for (let i = searchStart; i >= 0; i--) {
		if (/^[0-9,]+$/.test(parts[i].trim())) {
			vouchersIdx = i;
			break;
		}
	}

	let payMethodIdx: number;
	let leftSegment: string[];
	if (vouchersIdx != null && vouchersIdx - 1 >= 0) {
		payMethodIdx = vouchersIdx - 1;
		leftSegment = parts.slice(0, payMethodIdx);
	} else {
		payMethodIdx = searchStart;
		leftSegment = parts.slice(0, payMethodIdx);
	}

	const vendorId = leftSegment[0]?.trim() ?? "";
	const name =
		leftSegment.length >= 2
			? leftSegment
					.slice(1)
					.map((s) => s.trim())
					.filter(Boolean)
					.join(" ")
			: "";

	return {
		"Vendor ID": vendorId,
		Name: name,
		"Payment Method":
			payMethodIdx >= 0 && payMethodIdx < parts.length ? parts[payMethodIdx].trim() : "",
		"# of vouchers":
			vouchersIdx != null && vouchersIdx < parts.length
				? parseIntToken(parts[vouchersIdx])
				: null,
		Total: totalIdx != null ? parseMoney(parts[totalIdx]) : null,
		"Current Period": parseMoney(parts[currentIdx]),
		"31-60 Days": parseMoney(parts[aging31]),
		"61-90 Days": parseMoney(parts[aging61]),
		"91 and Over": parseMoney(parts[aging91]),
	};
}

/** Parse Aged AP summary PDF text into rows (+ totals). */
export function parseApDocument(doc: PdfDocument): ApRow[] {
	const rows: ApRow[] = [];
	const current = { vid: null as string | null, name: null as string | null, pm: null as string | null };

	for (const page of doc.pages) {
		for (const rawLine of page.text.split("\n")) {
			const line = rawLine.trim();
			if (!line) continue;
			if (nonDataLineMarkers.test(line) || footerMarkers.test(line)) continue;
			if (/^[-=]{5,}$/.test(line)) continue;

			const mV = vendorLineRe.exec(line);
			if (mV?.groups) {
				current.vid = mV.groups.vid.trim();
				current.name = mV.groups.name.trim();
				current.pm = (mV.groups.pm || "").trim();
				continue;
			}

			const mT = vouchersLineRe.exec(line);
			if (mT?.groups && current.vid) {
				rows.push({
					"Vendor ID": current.vid,
					Name: current.name || "",
					"Payment Method": current.pm || "",
					"# of vouchers": parseIntToken(mT.groups.count),
					Total: parseMoney(mT.groups.due),
					"Current Period": parseMoney(mT.groups.current),
					"31-60 Days": parseMoney(mT.groups.d31_60),
					"61-90 Days": parseMoney(mT.groups.d61_90),
					"91 and Over": parseMoney(mT.groups.d91p),
				});
				continue;
			}

			const parts = splitRe.split(line).filter((p) => p !== "");
			if (parts.length < 2) continue;
			const low = line.toLowerCase();
			if (low.startsWith("subtotal") || low.startsWith("total ") || low.endsWith(" total")) {
				continue;
			}
			const mapped = mapRow(parts);
			if (!mapped) continue;
			const hasAmount = [
				mapped.Total,
				mapped["Current Period"],
				mapped["31-60 Days"],
				mapped["61-90 Days"],
				mapped["91 and Over"],
			].some((v) => v != null);
			if (!mapped["Vendor ID"] || !hasAmount) continue;
			rows.push(mapped);
		}
	}

	return appendApTotals(rows);
}

export function appendApTotals(rows: ApRow[]): ApRow[] {
	if (rows.length === 0) return rows;
	const moneyCols = [
		"Total",
		"Current Period",
		"31-60 Days",
		"61-90 Days",
		"91 and Over",
	] as const;
	const totals: ApRow = {
		"Vendor ID": "Totals",
		Name: "",
		"Payment Method": "",
		"# of vouchers": null,
		Total: null,
		"Current Period": null,
		"31-60 Days": null,
		"61-90 Days": null,
		"91 and Over": null,
	};
	for (const col of moneyCols) {
		let sum = 0;
		let any = false;
		for (const r of rows) {
			const v = r[col];
			if (v != null) {
				sum += v;
				any = true;
			}
		}
		totals[col] = any ? sum : null;
	}
	return [...rows, totals];
}

export function parseApFromText(text: string): ApRow[] {
	return parseApDocument({
		pages: [{ pageNumber: 1, lines: [], text }],
	});
}
