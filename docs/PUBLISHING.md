# Publishing Docs & Data

How to put the extension in the browser stores and the app on Flathub. Build everything first:

```sh
bash extension/build.sh --zip
```

| Store | Upload | Cost | Review |
|---|---|---|---|
| Chrome Web Store | `extension/data-docs-extension-store.zip` | $5 once | 1–7 days |
| Edge Add-ons | `extension/data-docs-extension-store.zip` | free | up to 7 days |
| Firefox Add-ons | `extension/data-docs-extension-firefox.zip` | free | minutes (unlisted) to days (listed) |
| Flathub | see [flatpak/README.md](../flatpak/README.md) | free | days to weeks |

Every new upload needs a higher `version` in `extension/manifest.json`.

## Store IDs

| Store | Extension ID |
|---|---|
| Load unpacked (GitHub zip) | `cigokpbknkfmhhhinjnejdabdfefbgeb` |
| Chrome Web Store | `knjhjjhmaddjhggbmkipcnhbibhbdmfg` |
| Edge Add-ons | `iejngkefiliamnoccmkanmcedddladmh` (Store ID `0RDCKD888NFX`) |
| Firefox Add-ons | `docs-and-data@pokharel997.github.io` |

All of them are allowed to talk to the desktop app (`EXTENSION_ORIGINS` in `linux/src-tauri/src/host.rs`, `origins` in `app/main.swift`).

## Chrome Web Store

1. Sign up at https://chrome.google.com/webstore/devconsole (Google account, $5 fee, verify your email).
2. **New item** → upload `data-docs-extension-store.zip`.
3. **Store listing**: paste the description below. Add the icon (`extension/icons/icon128.png`), screenshots (1280×800: crop from `marketing/images/extension.png` or `marketing/assets/`), category *Productivity*.
4. **Privacy**: single purpose and permission reasons below. Data usage: tick nothing collected. Privacy policy URL: `https://github.com/Pokharel997/Docs-and-Data/blob/main/PRIVACY.md`.
5. **Distribution**: *Unlisted* (only people with the link) while testing, or *Public*.
6. **Submit for review**.
7. **After approval**, copy the extension ID from the dashboard and tell Claude (or add it yourself), so the desktop app accepts it:
   - `linux/src-tauri/src/host.rs`: add `"chrome-extension://<ID>/"` to `EXTENSION_ORIGINS`
   - `app/main.swift`: the `origin` in `NativeHost`

## Edge Add-ons

1. Register at https://partner.microsoft.com/dashboard/microsoftedge (free; a Microsoft account).
2. **Create new extension** → upload `data-docs-extension-store.zip`.
3. Same description, screenshots, privacy policy URL and permission reasons as Chrome.
4. Publish. Then add its ID to `EXTENSION_ORIGINS` as for Chrome.

## Firefox Add-ons (AMO)

1. Sign in at https://addons.mozilla.org/developers/ (free Mozilla account).
2. **Submit a New Add-on** and pick one:
   - **On your own** (unlisted): signed in minutes. You get a `.xpi` to share; testers drag it into Firefox. Good for testing.
   - **On this site** (listed): shown in the store, auto-updates, reviewed by people.
3. Upload `data-docs-extension-firefox.zip`.
4. **Source code**: when asked whether the code is minified, answer *yes* and upload a zip of the repository (`git archive -o source.zip HEAD`). The only minified files are pdf.js and pdf-lib, official builds. The notes for the reviewer are in `extension/amo-metadata.json` (`approval_notes`).
5. Same description and privacy policy. Licence: *GNU General Public License v3.0*. Data collection: *none* (already declared in the manifest).

From the command line instead (unlisted): create API keys at https://addons.mozilla.org/developers/addon/api/key/ and run

```sh
npx web-ext sign --channel=unlisted -s extension/dist-firefox --api-key=$AMO_JWT_ISSUER --api-secret=$AMO_JWT_SECRET
```

**What's different in Firefox:** Firefox doesn't let extensions read local `file://` pages. Local files and folders open in the desktop app instead (the desktop app registers itself with Firefox when it starts). Finished downloads are opened by fetching their web address again. Open files, Open folder and drag-and-drop work as in Chrome.

**Google sign-in in Firefox** uses a different redirect address. In the Google Cloud console, add the address Firefox shows under Settings → Google to the OAuth client's authorised redirect URIs.

---

## Listing text

**Name:** Docs & Data

**Summary (132 characters max):**
Edit spreadsheets, documents, PDFs and data files in browser tabs. Finished downloads open automatically.

**Description:** (no lists of file formats: the Chrome Web Store rejects them as keyword spam)

> Docs & Data turns your new tab into a workspace for the files you use every day. Each file opens in its own tab, and your changes save back to the file.
>
> What you can do:
> • Work with spreadsheets: formulas, sorting, filters, statistics and charts
> • Edit Word documents with formatting, tables and print preview
> • Sign PDFs, add text and pictures, highlight, fill in forms, and merge or split pages
> • Explore data files in a tree view, and preview notes as you write them
> • Open finished downloads automatically
> • Paste a link to a Google Doc or Sheet to open it
> • Compare two files, or show two tabs side by side
> • Hand a file to the free Docs & Data desktop app with "Open in app"
>
> Your files stay on your computer. Nothing is uploaded, and there's no account, tracking or ads.
>
> Free and open source: https://github.com/Pokharel997/Docs-and-Data

**Single purpose (Chrome):** Open, view and edit documents, spreadsheets, PDFs and data files in the browser.

**Permission reasons:**

| Permission | Why |
|---|---|
| downloads | Opens supported files when their download finishes, and saves edited files. |
| notifications | Asks whether to open a finished download (videos and audio), or explains a missing setting. |
| contextMenus | "Open link in Docs & Data" and the extension's settings on right-click. |
| activeTab | Opens the current tab's file when you click the toolbar button or press Alt+Shift+D. |
| webNavigation | Opens local spreadsheet and document links (file://) in the editor instead of downloading them. |
| storage | Keeps your settings, recent files and open tabs. |
| nativeMessaging | Hands files to the Docs & Data desktop app on the same computer and saves local files in place. |
| identity | Optional Google sign-in to open and save your own Google Docs and Sheets. |
| file:/// host access | Reads local files you open from file:// addresses. |
| optional all sites | Asked for only when you open a link to a file on a website, to download that file. |
| new tab override | The new tab page is the Docs & Data editor (the extension's main purpose). |
