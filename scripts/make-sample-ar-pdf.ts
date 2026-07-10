import { PDFDocument, StandardFonts } from "pdf-lib";
import { writeFileSync } from "node:fs";

const doc = await PDFDocument.create();
const page = doc.addPage([612, 792]);
const font = await doc.embedFont(StandardFonts.Helvetica);
const lines = [
	"DETAIL HISTORICAL AGED TRIAL BALANCE",
	"User Date: 04/30/2025",
	"CUST01    Acme Customer Corp",
	"INV1001 Invoice 01/15/2025 $250.00",
	"INV1002 Credit Memo 03/01/2025 $100.00",
	"CUST02    Beta Industries",
	"INV2001 Invoice 04/10/2025 $75.50",
];
let y = 750;
for (const line of lines) {
	page.drawText(line, { x: 40, y, size: 10, font });
	y -= 18;
}
const bytes = await doc.save();
writeFileSync("/tmp/gp-ar-sample.pdf", bytes);
console.log("wrote", bytes.length, "bytes");
