// Copies the pdf.js build into public/vendor so the app serves it from its own origin
// (no third-party script hosts). Runs as the wrangler build step and before `npm run dev`.
import { mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "vendor");
mkdirSync(out, { recursive: true });
for (const f of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  copyFileSync(join(root, "node_modules", "pdfjs-dist", "build", f), join(out, f));
}
copyFileSync(join(root, "node_modules", "pdfjs-dist", "LICENSE"), join(out, "pdfjs-LICENSE.txt"));
console.log("vendor: pdf.js copied to public/vendor");
