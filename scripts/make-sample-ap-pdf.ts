import { PDFDocument, StandardFonts } from "pdf-lib";
import { writeFileSync } from "node:fs";

const doc = await PDFDocument.create();
const page = doc.addPage([612, 792]);
const font = await doc.embedFont(StandardFonts.Helvetica);
const lines = [
	"Aged AP Trial Balance",
	"Vendor ID: V100  Name: Acme Parts Inc  Class ID: VEN  Payment Method: CHECK",
	"Voucher(s): 3  Aged Totals: $1,500.00 $500.00 $400.00 $300.00 $300.00",
	"Vendor ID: V200  Name: Beta Supply  Class ID: VEN  Payment Method: EFT",
	"Voucher(s): 1  Aged Totals: 250.00 250.00 0.00 0.00 0.00",
];
let y = 750;
for (const line of lines) {
	page.drawText(line, { x: 40, y, size: 10, font });
	y -= 20;
}
const bytes = await doc.save();
writeFileSync("/tmp/gp-ap-sample.pdf", bytes);
console.log("wrote", bytes.length, "bytes");
