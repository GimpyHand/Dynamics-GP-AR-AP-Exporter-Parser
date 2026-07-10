import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const root = dirname(require.resolve("pdfjs-dist/package.json"));
const worker = pathToFileURL(join(root, "legacy/build/pdf.worker.mjs")).href;
console.log("worker", worker);
pdfjs.GlobalWorkerOptions.workerSrc = worker;
console.log("set", pdfjs.GlobalWorkerOptions.workerSrc);

const data = new Uint8Array(readFileSync("/tmp/gp-ap-sample.pdf"));
const doc = await pdfjs.getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
console.log("pages", doc.numPages);
const page = await doc.getPage(1);
const content = await page.getTextContent();
console.log("items", content.items.length);
console.log(
	content.items
		.filter((i: { str?: string }) => "str" in i)
		.map((i: { str: string }) => i.str)
		.join(" | "),
);
await doc.destroy();
