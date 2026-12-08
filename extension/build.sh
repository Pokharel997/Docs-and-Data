#!/bin/bash
# Builds the browser extension.
#   bash extension/build.sh            → extension/dist (load it at chrome://extensions → Load unpacked)
#   bash extension/build.sh --zip      → also the zips below
#     data-docs-extension.zip          Chrome/Edge/Brave "Load unpacked" (keeps the fixed extension ID the desktop app knows)
#     data-docs-extension-store.zip    upload to the Chrome Web Store and Edge Add-ons (stores assign their own ID)
#     data-docs-extension-firefox.zip  upload to addons.mozilla.org, or load at about:debugging
set -euo pipefail
cd "$(dirname "$0")"

build() { # build <dir> <variant: chrome|store|firefox>
  local out=$1 variant=$2
  rm -rf "$out" && mkdir -p "$out"
  cp ../web/*.html ../web/*.css ../web/*.js ../web/*.svg "$out/"
  cp manifest.json background.js pages.js popup.html popup.js suggest.js "$out/"
  cp -R icons "$out/"
  python3 - "$out" "$variant" <<'EOF'
import json, sys
out, variant = sys.argv[1], sys.argv[2]
# ext.js (extension editor ↔ desktop app) runs before extras.js, which starts the page
p = f'{out}/index.html'
s = open(p, encoding='utf-8').read()
s = s.replace('<script src="extras.js"></script>', '<script src="ext.js"></script>\n<script src="extras.js"></script>')
s = s.replace('<title>Docs &amp; Data</title>', '<title>New tab · Docs &amp; Data</title>')
open(p, 'w', encoding='utf-8').write(s)

m = json.load(open('manifest.json', encoding='utf-8'))
if variant in ('store', 'firefox'):
    m.pop('key', None)  # the stores give the extension its own ID
if variant == 'firefox':
    m.pop('minimum_chrome_version', None)
    # Firefox runs background scripts (no service worker) and can't read file:// pages from an extension,
    # so the file:// suggestion pill is left out; local files go to the desktop app instead
    m['background'] = {'scripts': ['pages.js', 'background.js']}
    for k in ('content_scripts', 'web_accessible_resources', 'host_permissions'):
        m.pop(k, None)
    m['browser_specific_settings'] = {'gecko': {
        'id': 'docs-and-data@pokharel997.github.io',
        'strict_min_version': '140.0',
        'data_collection_permissions': {'required': ['none']},
    }}
json.dump(m, open(f'{out}/manifest.json', 'w', encoding='utf-8'), indent=2, ensure_ascii=False)
EOF
}

zipdir() { rm -f "$2"; (cd "$1" && zip -qr "../$2" .); echo "extension/$2"; }

build dist chrome
echo "Built extension/dist"
if [[ "${1:-}" == "--zip" ]]; then
  zipdir dist data-docs-extension.zip
  build dist-store store && zipdir dist-store data-docs-extension-store.zip
  build dist-firefox firefox && zipdir dist-firefox data-docs-extension-firefox.zip
fi
