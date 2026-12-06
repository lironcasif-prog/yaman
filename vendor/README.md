# vendor

Third-party files served as they came, so a chord sheet can be read in the
browser without installing anything.

- `pdf.min.mjs`, `pdf.worker.min.mjs` — [pdf.js](https://github.com/mozilla/pdf.js)
  6.5.438, the browser build of `pdfjs-dist`, under the Apache License 2.0.
  **דפי מקור** loads them the first time someone picks a PDF, and never on an
  ordinary visit. They draw the pages; nothing is fetched or uploaded.

To move to a newer pdf.js, install it under `tools/` and copy both files again:

```
cd tools && npm install pdfjs-dist@latest
cp node_modules/pdfjs-dist/build/pdf.min.mjs ../vendor/
cp node_modules/pdfjs-dist/build/pdf.worker.min.mjs ../vendor/
```
