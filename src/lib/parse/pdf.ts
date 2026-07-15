import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export type PdfWord = {
	text: string;
	x0: number;
	x1: number;
	top: number;
	xc: number;
};

export type PdfLine = {
	top: number;
	words: PdfWord[];
	text: string;
};

export type PdfPage = {
	pageNumber: number;
	lines: PdfLine[];
	text: string;
};

export type PdfDocument = {
	pages: PdfPage[];
};

const require = createRequire(import.meta.url);

function itemTransform(item: { transform?: number[]; width?: number; str?: string }): PdfWord | null {
	const t = item.transform;
	if (!t || t.length < 6) return null;
	const text = String(item.str ?? "");
	if (!text) return null;
	const x0 = t[4];
	const top = t[5];
	const width = typeof item.width === "number" ? item.width : text.length * Math.abs(t[0] || 6);
	const x1 = x0 + width;
	return { text, x0, x1, top, xc: (x0 + x1) / 2 };
}

function ensurePdfWorker(pdfjs: {
	GlobalWorkerOptions: { workerSrc: string };
}): void {
	if (pdfjs.GlobalWorkerOptions.workerSrc) return;
	const root = dirname(require.resolve("pdfjs-dist/package.json"));
	pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
		join(root, "legacy/build/pdf.worker.mjs"),
	).href;
}

/** Extract positioned words/lines from a PDF buffer via pdfjs. */
export async function extractPdf(data: ArrayBuffer | Uint8Array): Promise<PdfDocument> {
	const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
	ensurePdfWorker(pdfjs);

	const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
	const loadingTask = pdfjs.getDocument({
		data: bytes,
		useSystemFonts: true,
		isEvalSupported: false,
	});

	const doc = await loadingTask.promise;
	const pages: PdfPage[] = [];

	for (let i = 1; i <= doc.numPages; i++) {
		const page = await doc.getPage(i);
		const content = await page.getTextContent({ includeMarkedContent: false });
		const words: PdfWord[] = [];
		for (const raw of content.items) {
			if (!("str" in raw)) continue;
			const w = itemTransform(raw as { transform?: number[]; width?: number; str?: string });
			if (w) words.push(w);
		}

		const linesMap = new Map<number, PdfWord[]>();
		const lineTops: number[] = [];
		const lineKey = (top: number) => {
			for (const t of lineTops) {
				if (Math.abs(t - top) <= 3) return t;
			}
			const k = Math.round(top);
			lineTops.push(k);
			return k;
		};
		for (const w of words) {
			const key = lineKey(w.top);
			const list = linesMap.get(key) ?? [];
			list.push(w);
			linesMap.set(key, list);
		}

		const lines: PdfLine[] = [...linesMap.entries()]
			.sort((a, b) => b[0] - a[0]) // PDF y grows up; reading order top→bottom ≈ higher y first
			.map(([top, wlist]) => {
				const sorted = wlist.sort((a, b) => a.x0 - b.x0);
				return {
					top,
					words: sorted,
					text: sorted.map((w) => w.text).join(" ").trim(),
				};
			})
			.filter((l) => l.text.length > 0);

		pages.push({
			pageNumber: i,
			lines,
			text: lines.map((l) => l.text).join("\n"),
		});
	}

	await doc.destroy();
	return { pages };
}
