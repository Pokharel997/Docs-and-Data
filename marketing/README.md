# Marketing

In the app's own palette (slate, plus the four logo tile colours) with real screenshots of the app.

| File | What |
|---|---|
| `images/desktop.png` | Desktop app (3200×1800) |
| `images/extension.png` | Browser extension (3200×1800) |
| `images/both.png` | Desktop app + extension (3200×1800) |
| `pamphlet.pdf` | A4 landscape tri-fold, 2 sides (print double-sided, flip on short edge, fold in thirds) |
| `user-guide.pdf` | A4, 8 pages |
| `install-guide.pdf` | A4, 3 pages |

Sources are HTML in `src/` (`brand.css` holds the colours). Screenshots are in `assets/`.

To rebuild: serve the project's `web/` on port 8765, `extension/` on 8766 and this folder on 8767 (`python3 -m http.server`).
Then run the scripts in `tools/` with Node 20+ and `playwright-core` (they use the installed Google Chrome):
- `shots.mjs`, `popup.mjs` and `pdfshot.mjs` capture the app screenshots.
- `render.mjs png image-desktop image-extension image-both` renders the images.
- `render.mjs pdf pamphlet user-guide install-guide` renders the PDFs.
