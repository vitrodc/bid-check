// Copies third-party browser builds into public/vendor so the app serves them from its
// own origin (no third-party script hosts): pdf.js for reading PDFs, Tesseract.js for
// OCR of scanned pages (engine, LSTM cores and English model) and ExcelJS for the
// compliance-matrix export. Runs as the wrangler build step and before `npm run dev`.
import { mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = (...p) => join(root, "node_modules", ...p);
const out = join(root, "public", "vendor");
const copy = (from, to) => {
  mkdirSync(dirname(join(out, to)), { recursive: true });
  copyFileSync(from, join(out, to));
};

copy(nm("pdfjs-dist", "build", "pdf.min.mjs"), "pdf.min.mjs");
copy(nm("pdfjs-dist", "build", "pdf.worker.min.mjs"), "pdf.worker.min.mjs");
copy(nm("pdfjs-dist", "LICENSE"), "pdfjs-LICENSE.txt");

copy(nm("tesseract.js", "dist", "tesseract.esm.min.js"), "tesseract/tesseract.esm.min.js");
copy(nm("tesseract.js", "dist", "worker.min.js"), "tesseract/worker.min.js");
copy(nm("tesseract.js", "LICENSE.md"), "tesseract/LICENSE.md");
for (const f of ["tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"]) {
  copy(nm("tesseract.js-core", f), `tesseract/core/${f}`);
}
copy(nm("@tesseract.js-data", "eng", "4.0.0_best_int", "eng.traineddata.gz"), "tesseract/lang/eng.traineddata.gz");

copy(nm("exceljs", "dist", "exceljs.min.js"), "exceljs.min.js");
copy(nm("exceljs", "LICENSE"), "exceljs-LICENSE.txt");
console.log("vendor: pdf.js, Tesseract.js and ExcelJS copied to public/vendor");
