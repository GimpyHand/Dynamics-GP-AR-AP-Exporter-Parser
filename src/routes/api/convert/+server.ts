import { json, error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { extractPdf } from "$lib/parse/pdf";
import { parseApDocument } from "$lib/parse/ap";
import { parseArDocument } from "$lib/parse/ar";
import { buildApWorkbook, buildArWorkbook, outputFileName } from "$lib/parse/excel";
import {
	ensureDataDir,
	ingestReviewedXlsx,
	loadCorrections,
	saveCorrections,
} from "$lib/parse/corrections";

function dataDir(): string {
	return process.env.DATA_DIR || "./data";
}

export const POST: RequestHandler = async ({ request }) => {
	const form = await request.formData();
	const modeRaw = String(form.get("mode") || "").toUpperCase();
	if (modeRaw !== "AR" && modeRaw !== "AP") {
		throw error(400, "mode must be AR or AP");
	}
	const mode = modeRaw as "AR" | "AP";

	const file = form.get("file");
	if (!(file instanceof File)) {
		throw error(400, "PDF file required");
	}
	if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
		throw error(400, "Upload a PDF file");
	}

	const buf = new Uint8Array(await file.arrayBuffer());
	if (buf.byteLength === 0) throw error(400, "Empty file");

	const dir = dataDir();
	ensureDataDir(dir);

	try {
		const doc = await extractPdf(buf);

		if (mode === "AP") {
			const rows = parseApDocument(doc);
			const xlsx = buildApWorkbook(rows);
			const preview = rows.slice(0, 50);
			return json({
				ok: true,
				mode,
				rows: rows.length,
				fileName: outputFileName(file.name, mode),
				preview,
				xlsxBase64: Buffer.from(xlsx).toString("base64"),
			});
		}

		const corrections = loadCorrections(dir);
		const { parsed, review, appliedCorrections } = parseArDocument(doc, {
			fileName: file.name,
			corrections,
		});
		const xlsx = buildArWorkbook(parsed, review);
		return json({
			ok: true,
			mode,
			rows: parsed.length,
			appliedCorrections,
			fileName: outputFileName(file.name, mode),
			preview: parsed.slice(0, 50),
			xlsxBase64: Buffer.from(xlsx).toString("base64"),
		});
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		throw error(500, `Convert failed: ${msg}`);
	}
};

/** Ingest a reviewed AR workbook into corrections memory. */
export const PUT: RequestHandler = async ({ request }) => {
	const form = await request.formData();
	const file = form.get("file");
	if (!(file instanceof File)) throw error(400, "Reviewed xlsx required");

	const dir = dataDir();
	ensureDataDir(dir);
	const store = loadCorrections(dir);
	const buf = new Uint8Array(await file.arrayBuffer());
	const updated = ingestReviewedXlsx(buf, store);
	if (updated) saveCorrections(dir, store);
	return json({
		ok: true,
		updated,
		entries: Object.keys(store.entries).length,
	});
};
