import { mkdirSync } from "node:fs";
import { json, error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { extractPdf } from "$lib/parse/pdf";
import { parseApDocument } from "$lib/parse/ap";
import { parseArDocument } from "$lib/parse/ar";
import { buildApWorkbook, buildArWorkbook, outputFileName } from "$lib/parse/excel";
import { previewWithTotals } from "$lib/parse/preview";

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

	mkdirSync(dataDir(), { recursive: true });

	try {
		const doc = await extractPdf(buf);

		if (mode === "AP") {
			const rows = parseApDocument(doc);
			const xlsx = buildApWorkbook(rows);
			const preview = previewWithTotals(rows as Record<string, unknown>[], "AP");
			return json({
				ok: true,
				mode,
				rows: rows.length,
				fileName: outputFileName(file.name, mode),
				preview,
				xlsxBase64: Buffer.from(xlsx).toString("base64"),
			});
		}

		const parsed = parseArDocument(doc, { fileName: file.name });
		const xlsx = buildArWorkbook(parsed);
		return json({
			ok: true,
			mode,
			rows: parsed.length,
			fileName: outputFileName(file.name, mode),
			preview: previewWithTotals(parsed as Record<string, unknown>[], "AR"),
			xlsxBase64: Buffer.from(xlsx).toString("base64"),
		});
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		throw error(500, `Convert failed: ${msg}`);
	}
};
