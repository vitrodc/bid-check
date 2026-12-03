/* OCR (optical character recognition) for scanned PDF pages, run in the browser with
   Tesseract.js so page images never leave the laptop. The engine, its WebAssembly
   cores and the English model are served from /vendor. One worker is kept for the
   session; the model (about 3 MB) is cached by the browser after the first use. */

let workerP = null;

async function worker() {
  if (!workerP) {
    workerP = (async () => {
      const mod = await import("/vendor/tesseract/tesseract.esm.min.js");
      const createWorker = mod.createWorker || (mod.default && mod.default.createWorker);
      return createWorker("eng", 1, {
        workerPath: "/vendor/tesseract/worker.min.js",
        corePath: "/vendor/tesseract/core",
        langPath: "/vendor/tesseract/lang",
        gzip: true,
        workerBlobURL: false,
        cacheMethod: "write",
      });
    })().catch((e) => {
      workerP = null;
      throw e;
    });
  }
  return workerP;
}

/* image: a canvas. Returns { text, confidence }. */
export async function ocrImage(image) {
  const w = await worker();
  const r = await w.recognize(image);
  return { text: r.data.text || "", confidence: Math.round(r.data.confidence || 0) };
}

export async function stopOcr() {
  if (!workerP) return;
  const w = await workerP.catch(() => null);
  workerP = null;
  if (w) await w.terminate();
}
