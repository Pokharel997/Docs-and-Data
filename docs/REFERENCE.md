# Docs & Data: reference

Everything the app does, how to build it, and how the code is laid out. For an overview, see the [README](../README.md).

Tabbed app for spreadsheets (with formulas), Word documents, PDFs (sign, edit, merge, split, fill forms), PowerPoint, SQLite, JSON, Markdown and other text files, and videos, with whole-folder browsing. Successor to CSV Editor.

## Desktop app vs. browser extension

Both are full editors: create, open, edit and save files.

| | Desktop app (macOS, Linux, Windows) | Browser extension (Chrome, Edge, Brave, Vivaldi, Arc) |
|---|---|---|
| Opens | Files, folders, drag & drop, “Open with”, `datadocs://` links | Open files / Open folder, drag & drop, `file://` links and folders, link right-click menu, finished downloads, its New tab page |
| Creates | Documents, spreadsheets, Excel, JSON, Markdown, text | Same (New tab page → Create, or ⌘K) |
| Saves | Into the original file (with backups) | Files from Open files / Open folder / drag & drop: back into the original. Local `file://` files: in place through the desktop app's helper (with backups), otherwise through the save dialog. New and web files: save dialog |
| Hand-off | — | **Open in app** (next to Save) continues in the desktop app |

**Open in app** (extension):
- A local file (`file://…`) opens in the app as-is. Unsaved browser edits are saved first.
- Anything else (web files, new files, files picked in the extension) is saved, with the browser's edits, to `~/Documents/Docs & Data/`, then opened in the app.
- The extension reaches the app through a native messaging helper, which is the app binary itself (`com.datadocs.host`, commands `ping`, `open`, `save`, `write`, `stat`). The app registers the helper with every installed Chromium-based browser each time it starts, so open the desktop app once after installing it.
- Without the helper, the extension falls back to a `datadocs://open?path=…` link. Files that aren't on disk are then saved to `Downloads/Docs & Data/` first.
- The extension doesn't restore sessions (every new tab is a fresh page); closing a tab with unsaved changes asks first.

## File types

| Kind | Extensions | What you can do |
|---|---|---|
| Spreadsheets | `.csv` `.tsv` `.xlsx` `.jsonl` `.ndjson` | Edit cells, formulas, sort, filter, find & replace, sheets (Excel), charts, statistics |
| Databases | `.sqlite` `.sqlite3` `.db` `.db3` | Read-only: every table as a sheet plus a Schema sheet; filter, sort, chart, export to Excel/CSV/JSON |
| Documents | `.docx` (+ `.doc` `.rtf` `.odt` in the Mac app) | Formatted editing, saves real `.docx`; export Markdown, HTML, text, PDF |
| JSON | `.json` `.geojson` | Validate, format, tree view, queries like `users[?age>30].email` |
| Text | `.md` (live preview), `.html` (preview), `.xml` `.yaml` (tree view, convert to JSON), `.txt` `.log` `.srt` `.vtt`… | Find & replace, convert |
| PDF | `.pdf` | Add signatures (draw, type, or import a picture from your device), text, pictures, freehand drawing, white-out and highlights; move/resize/recolour them; rotate or remove pages; fill in forms; organise, merge and split; save into the PDF |
| Slides | `.pptx` | View slides with text, shapes, pictures and tables; speaker notes; present full screen; print/PDF; outline to Markdown or a document |
| Media | video, audio, images | Subtitles (`.srt`/`.vtt` next to the video load automatically), A–B repeat, save frame, resume where you stopped |

| Archives | `.zip` `.tar` `.tar.gz` `.tgz` `.gz` | Browse inside like a folder, find files by name, preview text, pictures, audio and video, open any supported file in its own tab, save single files; Extract all to a folder (Chrome/Edge/extension) |

Not supported: Parquet, EPUB, `.7z` `.rar` `.tar.bz2` `.tar.xz`, password-protected zips, old `.xls` / `.ppt`, OCR of scanned PDFs.

## Features

- **New tab page**: pinned files, recent files (filter by kind or name, pin ★, remove ×) and tools: Combine into PDF, Pictures to PDF, Compare two files, Search in files.
- **Formulas**: start a cell with `=` (e.g. `=SUM(B2:B9)`, `=VLOOKUP(A2,Prices!A:B,2,FALSE)`). About 100 functions (maths, logic, conditional, lookup, text, dates); references to other sheets; results recalculate as you type. The formula bar shows the cell's formula, suggests functions with their arguments, and outlines referenced cells in colour. **Functions** lists them all with examples. Errors (`#DIV/0!`, `#REF!`…) explain themselves on hover. Excel formulas are read and written.
- **PDF tools**: **Combine into PDF** (PDFs and pictures, with thumbnails, drag to reorder, page size and border for pictures); **Organise pages** (reorder, rotate, delete, extract, insert from another PDF or pictures); **Split** every N pages or by ranges (`1-3, 5-`). Form fields can be filled in and saved.
- **Slides**: thumbnails, ← → to move, Notes, ▶ Present (F5; arrows/space, Esc to stop). Export ▾ → print or save as PDF, outline as Markdown or a document, copy all text.
- **Version history** (desktop apps): right-click a tab (or File menu / ⌘K) → Version history… lists the saved backups of that file; Compare one with the open file, Open it as a copy, or Restore it as unsaved changes.
- **Tabs**: opening several files at once reads only the first; the others load when you click their tab (restored sessions work the same way). Drag to reorder, right-click for rename / compare / side by side / close others. **Rename…** renames the file itself when it's on disk (desktop apps, or files and folders opened in Chrome/Edge); the type stays the same.
- **Renamed elsewhere**: when another app (Finder, a terminal…) renames an open file, its tab, the recent list and the sidebar follow it, also after a restart. A file that was moved away or deleted gets a banner offering Save as…. Sidebar folders refresh when the window comes back to the front. `＋` opens the New tab page.
- **Side by side** (◫ in the tab bar): two tabs at once; click a pane to work in it.
- **PDF editing**:
  - **Signature ▾**: saved signatures (click to place), or **New signature…** to draw one, type it in a handwriting font, or **Import picture** from this device (PNG/JPEG/photo; the paper background can be made transparent). Saved signatures stay in the app; rename (✎) or delete (×) them in the same menu.
  - Placed items: drag to move, corner handle to resize, arrow keys to nudge, ⌫ to delete. The toolbar then offers ink colour (signatures), font/size/colour (text), Duplicate and **On every page** (initials).
  - **Text** (click to type, double-click to edit), **Picture**, **Draw**, **White-out**, **Highlight**; ⟲ ⟳ rotate and **Remove page** act on the current page. ⌘Z / Ctrl+Z undoes.
  - **Save** writes everything into the PDF; items stay editable until the tab is closed. More ▾ → save a copy, print, page as PNG. Encrypted PDFs can be viewed but not saved.
- **Folders**: sidebar tree with a name filter, **In files** search across file contents (including PDFs, Word, Excel, PowerPoint and SQLite), and right-click actions: new file, rename, delete (Mac: to Trash), Show in Finder.
- **Spreadsheet tools**:
  - Column ▾ menu: sort, filter (`text`, `=x`, `>10`, `empty`), statistics, chart, remove duplicates, split into tabs or sheets, insert/delete columns.
  - Selection: click `#` (or ⌘A / Ctrl+A) for everything, a row number for rows, a column header for columns; drag or Shift+click for ranges. Right-click a row number to insert or delete rows.
  - Paste tables from Google Docs / Sheets, Word, Excel or web pages; rows, columns and merged cells keep their place.
  - Range selection: drag or Shift+click. Copy/paste blocks to and from Excel or Google Sheets. Delete clears the selection, and the status bar shows sum and average.
  - Tools menu: append rows from another file, save as Excel/CSV/TSV/JSON/JSONL.
- **Documents**:
  - Pageless editing; **Print preview** (⌘P / Ctrl+P) splits the document into pages (Letter/A4/Legal, orientation, margins, page numbers) before printing or saving a PDF. Table header rows repeat on each page; **Page break** forces a new page.
  - Select text for the floating bar: style & size, bold/italic/underline/strike, inline code, colour, highlight, lists, alignment, link.
  - Fonts and sizes in the toolbar; add your own `.ttf`/`.otf`/`.woff` in Settings → Fonts.
  - Tables: size picker, ready-made layouts, and a table bar (insert/delete rows and columns, header row/column, styles).
- **JSON key search**: typing a plain key (e.g. `bbox`) in the query box finds it anywhere in the file.
- **Find & replace** (⌘F / Ctrl+F) in every editor. Enter or ⌘G jumps to the next match.
- **Compare** two files line by line in one tab (New tab page → Compare two files, or right-click a tab → Compare with…). **Change…** above either side swaps in another file or open tab; **↻ Refresh** picks up edits made in open tabs; **◫ Separate** opens the two files in their own tabs, side by side.
- **Charts**: bar or line, grouped by any column (count / sum / average / largest / smallest). Hover for values. Save as PNG/SVG or put into a document.
- **Session restore**: open tabs, folders, the side-by-side layout and unsaved edits come back on the next launch.
- **Changed on disk**: files edited by another app reload automatically, or ask first if you have unsaved changes.
- **Command palette** (⌘K / Ctrl+K): every command, export, open tab and folder file.
- **Dark mode**: Settings → Theme (system / light / dark).
- **Backups** (desktop apps): the previous version is copied to `Backups/<date>/` in the app data folder on every save (Mac: `~/Library/Application Support/Docs & Data/`, Linux: `~/.local/share/com.pokharel.datadocs/`), with `Backups/index.tsv` recording which file each copy came from. Browse them with Version history. Turn it off in Settings.
- **Import from Google**: paste a Google Docs or Sheets link (New tab page, ⌘K, or ⌘V on the New tab page). Sheets open as Excel workbooks (every tab), Docs as Word documents (headings, lists, tables, images). Files shared as “Anyone with the link” need no setup. Private files: follow the 5 steps in Settings → Google Docs & Sheets once, then add one or more Google accounts; each file is tried with each account and remembers the one that worked. Mac app uses an iOS-type client ID (accounts stay signed in via the Keychain); the extension and browser use a Web client ID (browser: page served over http(s)).
- **Pasting into documents** keeps tables, headings, lists and bold/italic from Google Docs, Sheets, Word and web pages, without their styling. Tab-separated text becomes a table.
- **Google Docs / Sheets**: copies the content and opens a new Google file; paste with ⌘V. One-click Drive upload once a Google account is added in Settings.

## Run

- **Browser**: open `web/index.html`, or serve it with `cd web && python3 -m http.server 8000`. Chrome and Edge can save back into the original files and folders. Other browsers download a copy.
- **macOS app**: `bash app/build.sh --install` → `/Applications/Docs & Data.app`.
- **Linux / Windows app** (Tauri):
  - On Linux, install the build libraries first: `libwebkit2gtk-4.1-dev librsvg2-dev patchelf`.
  - Then `cd linux && npm install && npm run build` → `.deb`, `.rpm` and `.AppImage` (Linux) or `.msi` and `.exe` (Windows) in `linux/src-tauri/target/release/bundle/`.
  - `.github/workflows/desktop.yml` builds all of these on GitHub: push a `v*` tag or run it by hand.
  - `.doc`, `.rtf` and `.odt` need LibreOffice on Linux.
- **Extension**:
  - Build it with `bash extension/build.sh`.
  - Go to `chrome://extensions`, turn on Developer mode, click **Load unpacked** and choose `extension/dist`.
  - In the extension's **Details**, turn on **Allow access to file URLs**. Local files and folders need it.
  - `--zip` also makes `extension/data-docs-extension.zip` (Load unpacked), `data-docs-extension-store.zip` (Chrome Web Store and Edge Add-ons) and `data-docs-extension-firefox.zip` (Firefox: no file:// access there, so local files go to the desktop app).

### Releases and updates

- Push a tag like `v1.2.3` (plain numbers only; Windows installers allow nothing else). GitHub Actions builds Linux, Windows, macOS and the extension and publishes a release with plain file names (`DocsAndData-linux-amd64.deb`…) and `latest.json`.
- Installed apps check `latest.json` once a day (Command palette → **Check for updates** checks now). Windows and Linux install the update themselves; `.deb`/`.rpm` ask for the admin password. The Mac app links to the download. Flatpak installs are updated by Flatpak.
- Updates are signed. The private key is in the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; the public key is in `linux/src-tauri/tauri.conf.json`. **Losing the private key means installed apps can never update again**, so keep a backup of it.
- One-line installers: `install.sh` (Linux, macOS) and `install.ps1` (Windows) download the latest release.
- Flathub: see `flatpak/README.md`.

The `.docx`, `.xlsx`, zip, Markdown and YAML code is built in (`web/*.js`). PDFs use two vendored libraries, loaded only when a PDF is opened: [pdf.js](https://github.com/mozilla/pdf.js) 3.11.174 (`web/pdfjs.min.js`, `web/pdfjs.worker.min.js`, Apache-2.0) to draw pages and [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (`web/pdf-lib.min.js`, MIT) to write them.

Extension notes:
- Click the toolbar button for **Open in Docs & Data**: it opens the current tab (local file or folder, Google Doc/Sheet, YouTube/Vimeo video, link to a supported file) in a new viewer tab. Local files also get **Edit in the desktop app**. `Alt+Shift+D` does the same; right-click a page or link for **Open … in Docs & Data**.
- Its ID is fixed by the `key` in `extension/manifest.json` (`cigokpbknkfmhhhinjnejdabdfefbgeb`), and the helper only answers that ID. A Chrome Web Store upload gets a different ID: add it to `allowed_origins` in `NativeHost`/`host.rs`.
- It replaces the browser's New tab page.
- It asks for access to a website only the first time you open a file from that site.
- Browsers installed as Flatpak or Snap can't start native helpers. With those, the `datadocs://` fallback is used.
- Firefox isn't supported.

## Shortcuts

| | Mac app | Browser |
|---|---|---|
| Command palette | ⌘K | Ctrl/⌘+K |
| New tab / close tab | ⌘T / ⌘W | Alt+T / Alt+W |
| Open / open folder | ⌘O / ⇧⌘O | Ctrl/⌘+O / +Shift |
| Save / save as | ⌘S / ⇧⌘S | Ctrl/⌘+S / +Shift |
| Find & replace / next match | ⌘F / ⌘G | Ctrl/⌘+F / Ctrl/⌘+G |
| Next / previous tab | ⇧⌘] / ⇧⌘[ | Alt+→ / Alt+← |
| Sidebar / side by side | ⌘\ / ⌥⌘\ | Ctrl/⌘+\ |
| Theme | ⇧⌘D | palette → Theme |

## Code layout

- `web/host.js`: platform layer (mac / linux / browser / extension).
- `web/core.js`: tabs, files, saving, folders, commands.
- `web/views.js`: editors, charts, compare.
- `web/doctools.js`: document fonts, floating format bar, table tools, paged print preview.
- `web/extras.js`: session, palette, settings.
- `web/ext.js`: extension viewer ↔ desktop app.
- `web/docx.js`, `web/xlsx.js`, `web/zip.js`, `web/formats.js`: file formats.
- `web/formula.js`: spreadsheet formula engine and function reference.
- `web/pdfview.js`, `web/pdftools.js`: PDF editor; combine, organise and split.
- `web/slides.js`: PowerPoint reader and slide viewer. `web/sqlite.js`: read-only SQLite reader.
- `app/main.swift`: macOS app and its extension helper.
- `linux/src-tauri/src/`: Linux/Windows app (`main.rs`), disk helpers (`files.rs`), extension helper (`host.rs`).
- `extension/`: manifest, background worker (file:// links, context menu, shortcut, downloads), toolbar popup (`popup.html`/`popup.js`), shared page detection (`pages.js`), build script.
- `design/`: logo and icon. `make-logos.py` draws the logos, `web/favicon.svg` and `app-icon.svg`. `render-icon.py` turns that into `app-icon.png`, which the Mac, Linux/Windows and extension builds use. `explorations/` holds earlier logo ideas.
