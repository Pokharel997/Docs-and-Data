<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/logo-horizontal-dark.svg">
    <img src="design/logo-horizontal-light.svg" alt="Docs & Data" height="72">
  </picture>
</p>

<h3 align="center">Every file. One window.</h3>

<p align="center">
  Spreadsheets, Word documents, PDFs, slides and data in tabs,<br>
  on your desktop and in your browser.
</p>

<p align="center">
  <a href="https://github.com/Pokharel997/Docs-and-Data/releases"><b>Download</b></a> ·
  <a href="marketing/install-guide.pdf"><b>Install guide</b></a> ·
  <a href="marketing/user-guide.pdf"><b>User guide</b></a> ·
  <a href="docs/REFERENCE.md"><b>Full reference</b></a>
</p>

<p align="center">
  <img src="marketing/images/both.png" alt="Docs & Data desktop app and browser extension" width="100%">
</p>

> **Testing preview.** Docs & Data is in early testing. Please report anything odd in [Issues](https://github.com/Pokharel997/Docs-and-Data/issues), with your system, browser and the file type.

## Desktop app

**macOS · Linux · Windows**

Open files and whole folders, edit them in tabs, and save straight back to disk with automatic backups.

<img src="marketing/images/desktop.png" alt="Docs & Data desktop app" width="100%">

- **Spreadsheets**: CSV, TSV and Excel with about 100 formulas, filters, statistics and charts.
- **Documents**: Word `.docx` with formatted editing, tables and print preview.
- **PDFs**: sign, add text and pictures, highlight, fill forms, merge and split.
- **Compare** two files in one tab; **side by side** for any two tabs.
- **Folders**: a sidebar tree, plus search inside every file.
- **Version history**, session restore, and renames that follow your files.

## Browser extension

**Chrome · Edge · Brave · Vivaldi · Arc**

Every new tab becomes Docs & Data, and files open as you meet them.

<img src="marketing/images/extension.png" alt="Docs & Data browser extension" width="100%">

- **Downloads** (CSV, Excel, Word, PDF, JSON) open automatically.
- **Local files** and folders (`file://`) open in the editor.
- **Google Docs and Sheets**: paste a link to open it.
- **Open in app** carries a tab over to the desktop app.

## File types

| | Formats | |
|---|---|---|
| 🟩 Spreadsheets | `.csv` `.tsv` `.xlsx` `.jsonl` `.sqlite` | Formulas, sort, filter, charts |
| 🟦 Documents | `.docx` (`.doc` `.rtf` `.odt` in the desktop app) | Formatted editing, export to PDF |
| 🟥 PDF | `.pdf` | Sign, annotate, forms, organise pages |
| 🟧 Slides | `.pptx` | View, notes, present |
| 🟨 Data and text | `.json` `.md` `.html` `.yaml` `.xml` `.txt` | Tree views, queries, live preview |
| 🟪 Media and archives | video, audio, images, `.zip` `.tar.gz` | Subtitles, browse archives |

## Get started

| | |
|---|---|
| **Linux** | Download the `.deb`, `.rpm` or `.AppImage` from [Releases](https://github.com/Pokharel997/Docs-and-Data/releases) |
| **Windows** | Download the `.msi` from [Releases](https://github.com/Pokharel997/Docs-and-Data/releases) |
| **macOS** | Build it: `bash app/build.sh --install` |
| **Browser** | Download `data-docs-extension.zip`, then `chrome://extensions` → Developer mode → Load unpacked |
| **Try it now** | Open `web/index.html` in a browser |

Step-by-step instructions are in the [Install guide](marketing/install-guide.pdf). Building from source, every feature and the code layout are in the [Full reference](docs/REFERENCE.md).

## Your files stay yours

Files are opened and saved on your computer. Nothing is uploaded unless you choose to send a file to Google Drive.
