# Third-party notices

Docs & Data is licensed under GPL-3.0-or-later (see [LICENSE](LICENSE)). It includes these libraries, which keep their own licences. pdf.js is the official legacy build, unchanged; pdf-lib is the official build with its licence line added at the top and the source-map line removed.

| Library | Version | Files | Licence |
|---|---|---|---|
| [pdf.js](https://github.com/mozilla/pdf.js), Copyright 2023 Mozilla Foundation | 3.11.174 (legacy build) | `web/pdfjs.min.js`, `web/pdfjs.worker.min.js` | [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [pdf-lib](https://github.com/Hopding/pdf-lib), Copyright (c) 2019 Andrew Dillon | 1.17.1 | `web/pdf-lib.min.js` | [MIT](https://github.com/Hopding/pdf-lib/blob/master/LICENSE.md) |

The desktop apps for Linux and Windows are built with [Tauri](https://tauri.app) (MIT or Apache-2.0) and other Rust crates under MIT, Apache-2.0 and similar permissive licences; see `linux/src-tauri/Cargo.lock`.
