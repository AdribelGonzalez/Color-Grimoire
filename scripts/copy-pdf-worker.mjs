// Copies the PDF.js worker into /public so the browser can load it (runs after npm install).
import { copyFileSync, mkdirSync } from 'node:fs';
const from = new URL('../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url);
mkdirSync(new URL('../public/', import.meta.url), { recursive: true });
copyFileSync(from, new URL('../public/pdf.worker.min.mjs', import.meta.url));
console.log('pdf worker copied');
