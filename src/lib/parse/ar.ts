import type { PdfDocument, PdfLine, PdfWord } from "./pdf";
import {
	buildDocKey,
	type CorrectionsStore,
	emptyCorrections,
	rowSignature,
} from "./corrections";
import { parseMoney as parseMoneyAp } from "./ap";

export type ArRow = {
	"Customer ID": string | null;
	"Customer Name": string | null;
	"Document Number": string;
	Type: string;
	Date: string;
	"0-30": number | null;
	"31-45": number | null;
	"45-60": number | null;
	"60-90": number | null;
	"91+": number | null;
	Page: number;
	"Needs Review"?: boolean;
};

export type ArReviewRow = ArRow & {
	Signature: string;
	RawLine: string;
	"Customer Name_Corrected": null;
	Type_Corrected: null;
	Date_Corrected: null;
	"0-30_Corrected": null;
	"31-45_Corrected": null;
	"45-60_Corrected": null;
	"60-90_Corrected": null;
	"91+_Corrected": null;
	"Review Comments": string;
};

export type ArParseResult = {
	parsed: ArRow[];
	review: ArReviewRow[];
	appliedCorrections: number;
};

const dateRe = /(?:\d{4}[-\/]\d{2}[-\/]\d{2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/;
const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
const docidRe = /^[A-Z0-9\-_]{2,}/;
const custHeaderBothRe =
	/^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s{2,}(.+)$/;
const custHeaderBothLooseRe =
	/^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s+(.+)$/;
const custHeaderIdOnlyRe =
	/^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s*$/;

const headerSkipRe =
	/(Receivables Management|DETAIL HISTORICAL AGED TRIAL BALANCE|Page:|System:|User ID:|Customer Type:|Totals:|====|---|Customer:|Document:|User Date:|Ranges:|Exclude:)/;

type BucketLabel = "0-30" | "31-45" | "45-60" | "60-90" | "91+";
const BUCKET_ORDER: BucketLabel[] = ["0-30", "31-45", "45-60", "60-90", "91+"];

const TARGETS: Record<BucketLabel, RegExp[]> = {
	"0-30": [/^0\s*[-–]?\s*30(?:\s*day|\s*days)?$/i],
	"31-45": [/^31\s*[-–]?\s*45(?:\s*day|\s*days)?$/i],
	"45-60": [/^45\s*[-–]?\s*60(?:\s*day|\s*days)?$/i],
	"60-90": [/^60\s*[-–]?\s*90(?:\s*day|\s*days)?$/i],
	"91+": [/^91\s*\+$/i, /^91\s*(?:and|&)\s*(?:over|older)$/i, /^91\s*\+?\s*\w*$/i],
};

function median(vals: number[]): number {
	const s = [...vals].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function detectColumnCenters(lines: PdfLine[]): Partial<Record<BucketLabel, number>> {
	const centers: Partial<Record<BucketLabel, number>> = {};
	for (const { words, text } of lines) {
		if (!text) continue;
		const low = text.toLowerCase();
		if (!["0", "31", "45", "60", "90", "91"].some((t) => low.includes(t))) continue;
		const n = words.length;
		for (let i = 0; i < n; i++) {
			for (let j = i; j < Math.min(i + 6, n); j++) {
				const seg = words
					.slice(i, j + 1)
					.map((w) => w.text)
					.join(" ");
				for (const label of BUCKET_ORDER) {
					if (centers[label] != null) continue;
					for (const pat of TARGETS[label]) {
						if (pat.test(seg.trim())) {
							centers[label] = (words[i].x0 + words[j].x1) / 2;
							break;
						}
					}
				}
			}
			if (Object.keys(centers).length >= 5) break;
		}
		if (Object.keys(centers).length >= 5) break;
	}
	return centers;
}

function buildBucketBounds(
	centers: Partial<Record<BucketLabel, number>>,
): Array<[BucketLabel, [number, number]]> | null {
	const items = BUCKET_ORDER.filter((l) => centers[l] != null)
		.map((l) => [l, centers[l]!] as [BucketLabel, number])
		.sort((a, b) => a[1] - b[1]);
	if (items.length < 2) return null;
	const xs = items.map(([, x]) => x);
	const mids = xs.slice(0, -1).map((a, i) => (a + xs[i + 1]) / 2);
	const bounds = [xs[0] - 45, ...mids, xs[xs.length - 1] + 45];
	return items.map(([lbl], i) => [lbl, [bounds[i], bounds[i + 1]]]);
}

function collectAmountSpans(words: PdfWord[]): Array<[string, number]> {
	const spans: Array<[string, number]> = [];
	let i = 0;
	const n = words.length;
	while (i < n) {
		const t = words[i].text;
		if (moneyRe.test(t) && new RegExp(`^${moneyRe.source}$`).test(t)) {
			spans.push([t, words[i].xc]);
			i++;
			continue;
		}
		if (
			(t === "(" || t === "-") &&
			i + 1 < n &&
			new RegExp(`^${moneyRe.source}$`).test(words[i + 1].text)
		) {
			let text = t + words[i + 1].text;
			let j = i + 1;
			if (t === "(" && j + 1 < n && words[j + 1].text === ")") {
				text += ")";
				j++;
			}
			spans.push([text, (words[i].x0 + words[j].x1) / 2]);
			i = j + 1;
			continue;
		}
		i++;
	}
	return spans;
}

function parseMoney(x: unknown): number | null {
	return parseMoneyAp(x);
}

function daysBetween(docDate: string, reportEnd: Date | null): number | null {
	if (!reportEnd) return null;
	const d = Date.parse(docDate);
	if (Number.isNaN(d)) return null;
	const a = new Date(d);
	a.setHours(0, 0, 0, 0);
	const b = new Date(reportEnd);
	b.setHours(0, 0, 0, 0);
	return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function bucketByDays(days: number): BucketLabel {
	if (days <= 30) return "0-30";
	if (days <= 45) return "31-45";
	if (days <= 60) return "45-60";
	if (days <= 90) return "60-90";
	return "91+";
}

function detectReportEndDate(doc: PdfDocument, fileName: string): Date | null {
	const mFname = fileName.match(
		/(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}/i,
	);
	if (mFname) {
		const d = Date.parse(mFname[0]);
		if (!Number.isNaN(d)) return new Date(d);
	}
	const first = doc.pages[0]?.text ?? "";
	const mUser = first.match(/User\s*Date\s*:\s*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/i);
	if (mUser) {
		const d = Date.parse(mUser[1]);
		if (!Number.isNaN(d)) return new Date(d);
	}
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	return today;
}

type RawAr = ArRow & { RawLine: string; Signature?: string; Discount?: string; Writeoff?: string };

export function parseArDocument(
	doc: PdfDocument,
	opts: {
		fileName?: string;
		corrections?: CorrectionsStore;
	} = {},
): ArParseResult {
	const fileName = opts.fileName ?? "";
	const corrections = opts.corrections ?? emptyCorrections();
	const reportEnd = detectReportEndDate(doc, fileName);

	// Global column centers
	const centersAccum: Record<BucketLabel, number[]> = {
		"0-30": [],
		"31-45": [],
		"45-60": [],
		"60-90": [],
		"91+": [],
	};
	const moneyXAll: number[] = [];

	for (const page of doc.pages) {
		const local = detectColumnCenters(page.lines);
		for (const lbl of BUCKET_ORDER) {
			if (local[lbl] != null) centersAccum[lbl].push(local[lbl]!);
		}
		for (const line of page.lines) {
			for (const [, xc] of collectAmountSpans(line.words)) moneyXAll.push(xc);
		}
	}

	const globalCenters: Partial<Record<BucketLabel, number>> = {};
	for (const lbl of BUCKET_ORDER) {
		if (centersAccum[lbl].length) globalCenters[lbl] = median(centersAccum[lbl]);
	}

	if (!BUCKET_ORDER.some((l) => globalCenters[l] != null) && moneyXAll.length >= 5) {
		const xs = [...moneyXAll].sort((a, b) => a - b);
		const dedup: number[] = [];
		for (const x of xs) {
			if (!dedup.length || Math.abs(dedup[dedup.length - 1] - x) > 8) dedup.push(x);
		}
		if (dedup.length >= 5) {
			const qstart = Math.floor(dedup.length * 0.3);
			const rhs = dedup.slice(qstart);
			if (rhs.length >= 5) {
				const qs = [0.05, 0.275, 0.5, 0.725, 0.95].map((p) => {
					const i = Math.min(Math.max(0, Math.floor(rhs.length * p)), rhs.length - 1);
					return rhs[i];
				});
				qs.sort((a, b) => a - b);
				BUCKET_ORDER.forEach((lbl, i) => {
					globalCenters[lbl] = qs[i];
				});
			}
		}
	}

	const globalBounds = buildBucketBounds(globalCenters);
	const rawRows: RawAr[] = [];
	let currentCustomerId: string | null = null;
	let currentCustomerName: string | null = null;
	let awaitingName = false;

	for (const page of doc.pages) {
		const localCenters = detectColumnCenters(page.lines);
		const useCenters = Object.keys(globalCenters).length ? globalCenters : localCenters;
		const bucketBounds = globalBounds ?? buildBucketBounds(localCenters);

		for (const line of page.lines) {
			const lineStripped = line.text.trim();
			if (!lineStripped) continue;

			const hasMoney = moneyRe.test(lineStripped);
			const hasDateInLine = dateRe.test(lineStripped);

			if (!hasMoney && !hasDateInLine) {
				if (/^[-=\s]{3,}$/.test(lineStripped)) {
					/* separator */
				} else {
					const mBoth =
						custHeaderBothRe.exec(lineStripped) ||
						custHeaderBothLooseRe.exec(lineStripped);
					if (mBoth) {
						currentCustomerId = mBoth[1].trim();
						currentCustomerName = mBoth[2].trim();
						awaitingName = false;
						continue;
					}
					const mId = custHeaderIdOnlyRe.exec(lineStripped);
					if (mId) {
						currentCustomerId = mId[1].trim();
						currentCustomerName = null;
						awaitingName = true;
						continue;
					}
				}
			}

			if (awaitingName) {
				const mName = /^Customer\s*(?:Name)?\s*:\s*(.+)$/i.exec(lineStripped);
				if (mName) {
					currentCustomerName = mName[1].trim();
					awaitingName = false;
					continue;
				}
				const toks2 = lineStripped.split(/\s+/);
				const looksLikeDoc = toks2.length > 0 && docidRe.test(toks2[0]);
				if (looksLikeDoc || hasMoney || hasDateInLine) {
					awaitingName = false;
				} else if (!headerSkipRe.test(lineStripped)) {
					currentCustomerName = lineStripped;
					awaitingName = false;
					continue;
				}
			}

			if (headerSkipRe.test(lineStripped)) continue;

			const tokens = lineStripped.split(/\s+/);
			if (!tokens.length || !docidRe.test(tokens[0])) continue;

			let dateIdx: number | null = null;
			let docDate: string | null = null;
			for (let i = 0; i < tokens.length; i++) {
				const m = dateRe.exec(tokens[i]);
				if (m) {
					dateIdx = i;
					docDate = m[0];
					break;
				}
			}
			if (dateIdx == null) {
				const mline = dateRe.exec(lineStripped);
				if (mline) {
					docDate = mline[0];
					for (let i = 0; i < tokens.length; i++) {
						if (tokens[i].includes(docDate)) {
							dateIdx = i;
							break;
						}
					}
				}
			}
			if (dateIdx == null || !docDate) continue;

			const docNumber = tokens[0];
			const docType = tokens.slice(1, dateIdx).join(" ").trim();
			let amounts = collectAmountSpans(line.words);
			// Fallback when PDF emits whole line as one glyph run (common in synthetic PDFs)
			if (amounts.length === 0) {
				for (const tok of tokens) {
					if (new RegExp(`^${moneyRe.source}$`).test(tok)) {
						amounts.push([tok, 0]);
					}
				}
			}
			const monies = amounts.map(([a]) => a);

			let col_0_30 = "";
			let col_31_45 = "";
			let col_45_60 = "";
			let col_60_90 = "";
			let col_91p = "";
			let discount = "";
			let writeoff = "";

			const setBucket = (b: BucketLabel | null, val: string) => {
				if (!b || !val) return;
				if (b === "0-30" && !col_0_30) col_0_30 = val;
				else if (b === "31-45" && !col_31_45) col_31_45 = val;
				else if (b === "45-60" && !col_45_60) col_45_60 = val;
				else if (b === "60-90" && !col_60_90) col_60_90 = val;
				else if (b === "91+" && !col_91p) col_91p = val;
			};

			const bucketForX = (xc: number): BucketLabel | null => {
				if (!bucketBounds) return null;
				for (const [lbl, [L, R]] of bucketBounds) {
					if (L <= xc && xc <= R) return lbl;
				}
				let best: BucketLabel | null = null;
				let bestDist = Infinity;
				for (const [lbl, [L, R]] of bucketBounds) {
					const mid = (L + R) / 2;
					const d = Math.abs(mid - xc);
					if (d < bestDist) {
						bestDist = d;
						best = lbl;
					}
				}
				return best;
			};

			if (monies.length >= 2) {
				if (bucketBounds) {
					for (const [other, xc] of amounts.slice(1)) {
						const b = bucketForX(xc);
						setBucket(b, other);
					}
					const nonzeros = [col_0_30, col_31_45, col_45_60, col_60_90, col_91p].filter(
						Boolean,
					);
					if (nonzeros.length === 0) {
						const days = daysBetween(docDate, reportEnd);
						if (days != null) setBucket(bucketByDays(days), monies[1]);
					}
				} else {
					const tm = [...monies];
					while (tm.length < 8) tm.push("");
					[, discount, writeoff, col_0_30, col_31_45, col_45_60, col_60_90, col_91p] =
						tm;
				}
			} else {
				const amount = monies[0] ?? "";
				const days = daysBetween(docDate, reportEnd);
				if (days != null) setBucket(bucketByDays(Math.max(0, days)), amount);
			}

			rawRows.push({
				"Customer ID": currentCustomerId,
				"Customer Name": currentCustomerName,
				"Document Number": docNumber,
				Type: docType,
				Date: docDate,
				Discount: discount,
				Writeoff: writeoff,
				"0-30": parseMoney(col_0_30),
				"31-45": parseMoney(col_31_45),
				"45-60": parseMoney(col_45_60),
				"60-90": parseMoney(col_60_90),
				"91+": parseMoney(col_91p),
				Page: page.pageNumber,
				RawLine: lineStripped.slice(0, 200),
			});
		}
	}

	// Backfill customer names within ID groups
	const byId = new Map<string, string>();
	for (const r of rawRows) {
		if (r["Customer ID"] && r["Customer Name"]) {
			byId.set(r["Customer ID"], r["Customer Name"]);
		}
	}
	for (const r of rawRows) {
		if (r["Customer ID"] && !r["Customer Name"] && byId.has(r["Customer ID"])) {
			r["Customer Name"] = byId.get(r["Customer ID"])!;
		}
	}

	// Apply corrections
	let applied = 0;
	for (const r of rawRows) {
		const sig = rowSignature(
			r["Document Number"],
			r.Date,
			r["Customer ID"],
			r.RawLine,
		);
		r.Signature = sig;
		const entry = corrections.entries[sig];
		if (entry?.fix) {
			for (const [k, v] of Object.entries(entry.fix)) {
				if (k in r) {
					(r as Record<string, unknown>)[k] = v;
					applied++;
				}
			}
		}
		const dkey = buildDocKey(r["Document Number"], r.Date, r["Customer ID"]);
		const byDoc = corrections.by_doc_key[dkey];
		if (byDoc?.fix) {
			for (const [k, v] of Object.entries(byDoc.fix)) {
				if (k in r) {
					(r as Record<string, unknown>)[k] = v;
					applied++;
				}
			}
		}
		r["Needs Review"] = Boolean(r["Customer ID"] && !r["Customer Name"]);
	}

	const review: ArReviewRow[] = rawRows.map((r) => ({
		Signature: r.Signature!,
		"Customer ID": r["Customer ID"],
		"Customer Name": r["Customer Name"],
		"Document Number": r["Document Number"],
		Type: r.Type,
		Date: r.Date,
		"0-30": r["0-30"],
		"31-45": r["31-45"],
		"45-60": r["45-60"],
		"60-90": r["60-90"],
		"91+": r["91+"],
		Page: r.Page,
		RawLine: r.RawLine,
		"Needs Review": r["Needs Review"],
		"Customer Name_Corrected": null,
		Type_Corrected: null,
		Date_Corrected: null,
		"0-30_Corrected": null,
		"31-45_Corrected": null,
		"45-60_Corrected": null,
		"60-90_Corrected": null,
		"91+_Corrected": null,
		"Review Comments": "",
	}));

	const parsed: ArRow[] = rawRows.map((r) => ({
		"Customer ID": r["Customer ID"],
		"Customer Name": r["Customer Name"],
		"Document Number": r["Document Number"],
		Type: r.Type,
		Date: r.Date,
		"0-30": r["0-30"],
		"31-45": r["31-45"],
		"45-60": r["45-60"],
		"60-90": r["60-90"],
		"91+": r["91+"],
		Page: r.Page,
		"Needs Review": r["Needs Review"],
	}));

	const withTotals = appendArTotals(parsed);
	return { parsed: withTotals, review, appliedCorrections: applied };
}

export function appendArTotals(rows: ArRow[]): ArRow[] {
	if (!rows.length) return rows;
	const money = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;
	const totals: ArRow = {
		"Customer ID": "Totals",
		"Customer Name": null,
		"Document Number": "",
		Type: "",
		Date: "",
		"0-30": null,
		"31-45": null,
		"45-60": null,
		"60-90": null,
		"91+": null,
		Page: 0,
	};
	let grand = 0;
	for (const col of money) {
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
		if (any) grand += sum;
	}
	// Place grand total in 5th column (Date) like legacy when present
	totals.Date = String(grand);
	return [...rows, totals];
}
