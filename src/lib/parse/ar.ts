import type { PdfDocument, PdfLine, PdfWord } from "./pdf";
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

function isHyphenMergedAmount(text: string): boolean {
	return /^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/.test(
		text,
	);
}

function detectCentersFromTotalsLines(lines: PdfLine[]): Partial<Record<BucketLabel, number>> {
	const acc: Record<BucketLabel, number[]> = {
		"0-30": [],
		"31-45": [],
		"45-60": [],
		"60-90": [],
		"91+": [],
	};
	for (const { words, text } of lines) {
		const t = text.trim();
		if (!/^Totals:/i.test(t)) continue;
		// Do not split hyphen-merged tokens — one PDF cell = one aging column.
		const spans = collectAmountSpans(words, "x1", false);
		// Five-span customer totals omit 91+ and mis-map hyphen cells; use six-span lines only.
		if (spans.length < 6) continue;
		const pushCenter = (i: number, x: number, text: string) => {
			if (isHyphenMergedAmount(text)) return;
			if (i >= 0 && i < 5) acc[BUCKET_ORDER[i]].push(x);
		};
		for (let i = 0; i < 5; i++) pushCenter(i, spans[i + 1][1], spans[i + 1][0]);
	}
	const out: Partial<Record<BucketLabel, number>> = {};
	for (const lbl of BUCKET_ORDER) {
		if (acc[lbl].length) out[lbl] = median(acc[lbl]);
	}
	return out;
}

function isMoneyOnlyContinuation(line: PdfLine): boolean {
	const t = line.text.trim();
	if (!t || /^Totals:/i.test(t)) return false;
	if (headerSkipRe.test(t)) return false;
	if (custHeaderBothRe.test(t) || custHeaderIdOnlyRe.test(t)) return false;
	const toks = t.split(/\s+/).filter(Boolean);
	if (toks.length && docidRe.test(toks[0])) return false;
	if (dateRe.test(t)) return false;
	if (!collectAmountSpans(line.words).length) return false;
	for (const tok of toks) {
		if (tok === "(" || tok === ")" || tok === "-") continue;
		if (!new RegExp(`^${moneyRe.source}$`).test(tok)) return false;
	}
	return true;
}

function mergeContinuationLines(lines: PdfLine[]): PdfLine[] {
	const out: PdfLine[] = [];
	for (const line of lines) {
		if (isMoneyOnlyContinuation(line) && out.length) {
			const prev = out[out.length - 1]!;
			prev.words = [...prev.words, ...line.words].sort((a, b) => a.x0 - b.x0);
			prev.text = prev.words.map((w) => w.text).join(" ").replace(/\s+/g, " ").trim();
			continue;
		}
		out.push({ top: line.top, words: [...line.words], text: line.text });
	}
	return out;
}

function emptyBucketStrings(): Record<BucketLabel, string> {
	return { "0-30": "", "31-45": "", "45-60": "", "60-90": "", "91+": "" };
}

function parseBucketAmount(s: string): number | null {
	const v = parseMoney(s);
	if (v == null || v === 0) return null;
	return v;
}

function bucketForNearest(
	centers: Partial<Record<BucketLabel, number>>,
): ((xc: number) => BucketLabel | null) | null {
	const items = BUCKET_ORDER.filter((l) => centers[l] != null).map(
		(l) => [l, centers[l]!] as [BucketLabel, number],
	);
	if (items.length < 2) return null;
	return (xc: number) => {
		let best: BucketLabel | null = null;
		let bestDist = Infinity;
		for (const [lbl, c] of items) {
			const d = Math.abs(c - xc);
			if (d < bestDist) {
				bestDist = d;
				best = lbl;
			}
		}
		return best;
	};
}

function collectAmountWords(words: PdfWord[], splitHyphen = true): Array<{ text: string; x0: number; x1: number }> {
	const spans: Array<{ text: string; x0: number; x1: number }> = [];
	let i = 0;
	const n = words.length;
	while (i < n) {
		const t = words[i].text;
		const hyphenMoney =
			splitHyphen &&
			t.match(/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/);
		if (hyphenMoney) {
			const w = words[i];
			let second = hyphenMoney[2];
			if (t.includes(".00-$") && !second.startsWith("-") && !second.startsWith("(")) {
				second = `-${second}`;
			}
			const totalLen = t.length;
			const splitX = w.x0 + (w.x1 - w.x0) * (hyphenMoney[1].length / totalLen);
			spans.push({ text: hyphenMoney[1], x0: w.x0, x1: splitX });
			spans.push({ text: second, x0: splitX, x1: w.x1 });
			i++;
			continue;
		}
		if (
			moneyRe.test(t) &&
			(new RegExp(`^${moneyRe.source}$`).test(t) ||
				/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/.test(t))
		) {
			spans.push({ text: t, x0: words[i].x0, x1: words[i].x1 });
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
			spans.push({ text, x0: words[i].x0, x1: words[j].x1 });
			i = j + 1;
			continue;
		}
		i++;
	}
	return spans;
}

function pmtAgingBucketX(
	amountWords: Array<{ text: string; x0: number; x1: number }>,
	bucketForX: (xc: number) => BucketLabel | null,
	bucketBounds: Array<[BucketLabel, [number, number]]> | null,
): number {
	if (amountWords.length < 2) return amountWords[amountWords.length - 1]?.x1 ?? 0;
	const v0 = parseMoney(amountWords[0]!.text);
	const v1 = parseMoney(amountWords[1]!.text);
	if (v0 == null || v0 === 0 || v0 !== v1) return amountWords[1]!.x1;
	const x0 = amountWords[1]!.x0;
	const x1 = amountWords[1]!.x1;
	const labelAt = (x: number): BucketLabel | null => {
		if (bucketBounds) {
			for (const [lbl, [L, R]] of bucketBounds) {
				if (L <= x && x <= R) return lbl;
			}
		}
		return bucketForX(x);
	};
	const b0 = labelAt(x0);
	const b1 = labelAt(x1);
	if (b0 === "0-30" && b1 === "31-45") return x0;
	if (b0 === "31-45" && b1 === "45-60") {
		// Wide payment cells span two columns; left edge distinguishes 31-45 vs 45-60.
		return x0 < x1 - 50 ? x0 : x1;
	}
	return x1;
}

function assignBucketAmounts(
	words: PdfWord[],
	tokens: string[],
	docDate: string,
	reportEnd: Date | null,
	bucketBounds: Array<[BucketLabel, [number, number]]> | null,
	nearestCenters: Partial<Record<BucketLabel, number>> | null = null,
	docType = "",
): Record<BucketLabel, string> {
	const cols = emptyBucketStrings();
	const amountWords = collectAmountWords(words);
	let amounts: Array<[string, number]> = amountWords.map((w) => [w.text, w.x1]);
	const isPmt = docType.trim().toUpperCase() === "PMT";
	if (amounts.length === 0) {
		for (const tok of tokens) {
			if (new RegExp(`^${moneyRe.source}$`).test(tok)) amounts.push([tok, 0]);
		}
	}

	const bucketNearest = nearestCenters ? bucketForNearest(nearestCenters) : null;

	const bucketForX = (xc: number): BucketLabel | null => {
		if (bucketNearest) return bucketNearest(xc);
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

	const applyDateFallback = (primary: string) => {
		const days = daysBetween(docDate, reportEnd);
		if (days == null || !primary) return;
		cols[bucketByDays(Math.max(0, days))] = primary;
	};

	if (amounts.length >= 2 && (bucketBounds || bucketNearest)) {
		const assigned = emptyBucketStrings();

		if (isPmt && amountWords.length >= 2) {
			const v0 = parseMoney(amountWords[0]!.text);
			const v1 = parseMoney(amountWords[1]!.text);
			if (v0 != null && v0 !== 0 && v0 === v1) {
				const agingX = pmtAgingBucketX(amountWords, bucketForX, bucketBounds);
				let b: BucketLabel | null = null;
				if (bucketBounds) {
					for (const [lbl, [L, R]] of bucketBounds) {
						if (L <= agingX && agingX <= R) {
							b = lbl;
							break;
						}
					}
				}
				b ??= bucketForX(agingX);
				if (b) {
					assigned[b] = amountWords[1]!.text;
					return assigned;
				}
			}
		}

		const rest = amounts.slice(1);
		const restNonZero = rest.filter(([t]) => {
			const v = parseMoney(t);
			return v != null && v !== 0;
		});
		if (restNonZero.length >= 2) {
			const vals = restNonZero.map(([t]) => parseMoney(t));
			const allSame = vals.every((v) => v === vals[0]);
			if (allSame) {
				// Aging amount is the rightmost duplicate; left copy is document total.
				const [, xc] = restNonZero[restNonZero.length - 1]!;
				const b = bucketForX(xc);
				if (b) {
					assigned[b] = restNonZero[restNonZero.length - 1]![0];
					return assigned;
				}
			}
		}
		for (const [val, xc] of rest) {
			const b = bucketForX(xc);
			if (b && !assigned[b]) assigned[b] = val;
		}
		const nonzeros = BUCKET_ORDER.filter((b) => {
			const v = parseMoney(assigned[b]);
			return v != null && v !== 0;
		});
		if (nonzeros.length) return assigned;
		const primary = amounts[1]?.[0] ?? amounts[0]?.[0] ?? "";
		applyDateFallback(primary);
		return cols;
	}

	if (amounts.length >= 2 && !bucketBounds) {
		const primary = amounts[1]?.[0] ?? amounts[0]?.[0] ?? "";
		applyDateFallback(primary);
		return cols;
	}

	const primary = amounts.find(([t]) => {
		const v = parseMoney(t);
		return v != null && v !== 0;
	})?.[0];
	if (primary) applyDateFallback(primary);
	return cols;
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
	const bounds = [xs[0] - 30, ...mids, xs[xs.length - 1] + 30];
	return items.map(([lbl], i) => [lbl, [bounds[i], bounds[i + 1]]]);
}

function collectAmountSpans(
	words: PdfWord[],
	pos: "x0" | "xc" | "x1" = "xc",
	splitHyphen = true,
): Array<[string, number]> {
	const spans: Array<[string, number]> = [];
	let i = 0;
	const n = words.length;
	const px = (w: PdfWord) => (pos === "x0" ? w.x0 : pos === "x1" ? w.x1 : w.xc);
	while (i < n) {
		const t = words[i].text;
		const hyphenMoney =
			splitHyphen &&
			t.match(/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/);
		if (hyphenMoney) {
			const w = words[i];
			let first = hyphenMoney[1];
			let second = hyphenMoney[2];
			if (t.includes(".00-$") && !second.startsWith("-") && !second.startsWith("(")) {
				second = `-${second}`;
			}
			const totalLen = t.length;
			const firstLen = first.length;
			const splitX = w.x0 + (w.x1 - w.x0) * (firstLen / totalLen);
			spans.push([first, pos === "x1" ? splitX : w.x0]);
			spans.push([second, pos === "x1" ? w.x1 : splitX]);
			i++;
			continue;
		}
		if (
			moneyRe.test(t) &&
			(new RegExp(`^${moneyRe.source}$`).test(t) ||
				/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/.test(t))
		) {
			spans.push([t, px(words[i])]);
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
			spans.push([text, pos === "x1" ? words[j].x1 : words[i].x0]);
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
	const mMonthYear = fileName.match(
		/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/i,
	);
	if (mMonthYear) {
		const d = Date.parse(`${mMonthYear[1]} 1, ${mMonthYear[2]}`);
		if (!Number.isNaN(d)) {
			const end = new Date(d);
			end.setMonth(end.getMonth() + 1, 0);
			end.setHours(0, 0, 0, 0);
			return end;
		}
	}
	const first = doc.pages[0]?.text ?? "";
	const mAging = first.match(/Aging\s*Date\s*:\s*(\d{4}-\d{2}-\d{2})/i);
	if (mAging) {
		const d = Date.parse(mAging[1]);
		if (!Number.isNaN(d)) return new Date(d);
	}
	const mUser = first.match(/User\s*Date\s*:\s*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/i);
	if (mUser) {
		const d = Date.parse(mUser[1]);
		if (!Number.isNaN(d)) return new Date(d);
	}
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	return today;
}

type RawAr = ArRow & { RawLine: string; Discount?: string; Writeoff?: string };

export function parseArDocument(
	doc: PdfDocument,
	opts: { fileName?: string } = {},
): ArRow[] {
	const fileName = opts.fileName ?? "";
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

	const allLines = doc.pages.flatMap((p) => p.lines);
	const totalsCenters = detectCentersFromTotalsLines(allLines);

	const globalCenters: Partial<Record<BucketLabel, number>> = { ...totalsCenters };
	for (const lbl of BUCKET_ORDER) {
		if (globalCenters[lbl] != null) continue;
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
		const pageTotalsCenters = detectCentersFromTotalsLines(page.lines);
		const bucketBounds =
			buildBucketBounds(pageTotalsCenters) ??
			globalBounds ??
			buildBucketBounds(localCenters);
		const bucketNearest =
			Object.keys(pageTotalsCenters).length >= 4 ? pageTotalsCenters : globalCenters;
		const mergedLines = mergeContinuationLines(page.lines);

		for (const line of mergedLines) {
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
			const bucketCols = assignBucketAmounts(
				line.words,
				tokens,
				docDate,
				reportEnd,
				bucketBounds,
				bucketNearest,
				docType,
			);

			rawRows.push({
				"Customer ID": currentCustomerId,
				"Customer Name": currentCustomerName,
				"Document Number": docNumber,
				Type: docType,
				Date: docDate,
				Discount: "",
				Writeoff: "",
				"0-30": parseBucketAmount(bucketCols["0-30"]),
				"31-45": parseBucketAmount(bucketCols["31-45"]),
				"45-60": parseBucketAmount(bucketCols["45-60"]),
				"60-90": parseBucketAmount(bucketCols["60-90"]),
				"91+": parseBucketAmount(bucketCols["91+"]),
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

	for (const r of rawRows) {
		r["Needs Review"] = Boolean(r["Customer ID"] && !r["Customer Name"]);
	}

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

	return appendArTotals(parsed);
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
