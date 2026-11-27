// Copies browser-side workers/data into /public after npm install, so the app serves them itself
// (no third-party CDN, which iPad content blockers or networks may block):
//   • PDF.js worker (book page import)
//   • Tesseract OCR worker, engine and English data (reading marker codes from screenshots)
import { copyFileSync, mkdirSync } from 'node:fs';
const r = (p) => new URL(p, import.meta.url);
mkdirSync(r('../public/tesseract/'), { recursive: true });
const files = [
  ['../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', '../public/pdf.worker.min.mjs'],
  ['../node_modules/tesseract.js/dist/worker.min.js', '../public/tesseract/worker.min.js'],
  ['../node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', '../public/tesseract/tesseract-core-lstm.wasm.js'],
  ['../node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', '../public/tesseract/tesseract-core-simd-lstm.wasm.js'],
  ['../node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', '../public/tesseract/eng.traineddata.gz'],
];
for (const [from, to] of files) copyFileSync(r(from), r(to));
console.log('browser workers copied');
