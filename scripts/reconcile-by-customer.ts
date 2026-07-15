import { readFileSync } from "node:fs";
import { extractPdf } from "../src/lib/parse/pdf.ts";
import { parseArDocument } from "../src/lib/parse/ar.ts";

const path =
	"/media/alex/Gimpy Files/Cadorath/LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf";
const doc = await extractPdf(new Uint8Array(readFileSync(path)));

const moneyRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
const fullMoney = new RegExp(`^${moneyRe.source}$`);
const hyphenRe =
	/^(\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2})-(-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?)$/;

function collectSpans(words: { text: string; x1: number }[]) {
	const spans: [string, number][] = [];
	for (const w of words) {
		const h = w.text.match(hyphenRe);
		if (h) {
			let second = h[2];
			if (w.text.includes(".00-$") && !second.startsWith("-") && !second.startsWith("(")) {
				second = `-${second}`;
			}
			spans.push([h[1], w.x1]);
			spans.push([second, w.x1]);
			continue;
		}
		if (fullMoney.test(w.text)) spans.push([w.text, w.x1]);
	}
	return spans;
}

function parseMoney(s: string): number {
	return Number(s.replace(/[$,]/g, "").replace(/\(/g, "-").replace(/\)/g, ""));
}

const order = ["0-30", "31-45", "45-60", "60-90", "91+"] as const;

const rows = parseArDocument(doc, { fileName: "LAFAYETTE AGED AR DETAIL NOVEMBER 2025.pdf" }).filter(
	(r) => r["Customer ID"] !== "Totals",
);

const custHeaderBothRe =
	/^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s{2,}(.+)$/;
const custHeaderBothLooseRe =
	/^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s+(.+)$/;
const custHeaderIdOnlyRe =
	/^(?:Customer\s*(?:Number|No\.?|ID)?\s*:\s*)?([A-Z0-9][A-Z0-9\-_]{1,})\s*$/;
const headerSkipRe =
	/(Receivables Management|DETAIL HISTORICAL AGED TRIAL BALANCE|Page:|System:|User ID:|Customer Type:|Totals:|====|---|Customer:|Document:|User Date:|Ranges:|Exclude:)/;
const moneyLineRe = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?/;
const dateRe = /(?:\d{4}[-\/]\d{2}[-\/]\d{2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/;

type Buckets = Record<(typeof order)[number], number>;
const expectedByCustomer = new Map<string, Buckets>();
let currentCustomer: string | null = null;
let awaitingName = false;

for (const page of doc.pages) {
	for (const line of page.lines) {
		const t = line.text.trim();
		if (!t) continue;
		const hasMoney = moneyLineRe.test(t);
		const hasDate = dateRe.test(t);

		if (!hasMoney && !hasDate) {
			const mBoth = custHeaderBothRe.exec(t) || custHeaderBothLooseRe.exec(t);
			if (mBoth) {
				currentCustomer = mBoth[1].trim();
				awaitingName = false;
				continue;
			}
			const mId = custHeaderIdOnlyRe.exec(t);
			if (mId) {
				currentCustomer = mId[1].trim();
				awaitingName = true;
				continue;
			}
		}

		if (awaitingName && /^Customer\s*(?:Name)?\s*:/i.test(t)) {
			awaitingName = false;
			continue;
		}

		if (/^Totals:/i.test(t) && currentCustomer) {
			const spans = collectSpans(line.words);
			if (spans.length < 6) continue;
			const b = Object.fromEntries(order.map((c) => [c, 0])) as Buckets;
			for (let i = 0; i < 5; i++) b[order[i]] = parseMoney(spans[i + 1]![0]);
			expectedByCustomer.set(currentCustomer, b);
		}
	}
}

// Sum parsed by customer
const parsedByCustomer = new Map<string, Buckets>();
for (const r of rows) {
	const id = r["Customer ID"];
	if (!id) continue;
	if (!parsedByCustomer.has(id)) {
		parsedByCustomer.set(
			id,
			Object.fromEntries(order.map((c) => [c, 0])) as Buckets,
		);
	}
	const b = parsedByCustomer.get(id)!;
	for (const c of order) b[c] += r[c] ?? 0;
}

const bucketDiff = Object.fromEntries(order.map((c) => [c, 0])) as Buckets;
const badCustomers: { id: string; col: string; exp: number; got: number }[] = [];

for (const [id, exp] of expectedByCustomer) {
	const got = parsedByCustomer.get(id);
	if (!got) {
		console.log("missing customer in parse", id);
		continue;
	}
	for (const c of order) {
		const d = got[c] - exp[c];
		if (Math.abs(d) > 0.01) {
			bucketDiff[c] += d;
			badCustomers.push({ id, col: c, exp: exp[c], got: got[c] });
		}
	}
}

console.log("Aggregate diff by bucket (parsed - expected):");
for (const c of order) console.log(c, bucketDiff[c].toFixed(2));

console.log("\nCustomers with mismatches:", badCustomers.length);
badCustomers.sort((a, b) => Math.abs(b.got - b.exp) - Math.abs(a.got - a.exp));
for (const x of badCustomers.slice(0, 25)) {
	console.log(x.id, x.col, "expected", x.exp.toFixed(2), "got", x.got.toFixed(2), "delta", (x.got - x.exp).toFixed(2));
}
