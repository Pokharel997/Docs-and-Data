#!/bin/sh
# Installs (or updates) the Docs & Data desktop app on Linux and macOS:
#   curl -fsSL https://raw.githubusercontent.com/Pokharel997/Docs-and-Data/main/install.sh | sh
# Linux: the .deb (Debian, Ubuntu, Mint…) or .rpm (Fedora, openSUSE…) package, otherwise the AppImage.
# macOS: copies the app into /Applications. The browser extension is installed from your browser's store.
set -eu

REPO="Pokharel997/Docs-and-Data"
BASE="${DOCS_DATA_BASE:-https://github.com/$REPO/releases/latest/download}"
say() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'Docs & Data: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1; }
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fetch() { # fetch <file name> → $TMP/<file name>
  say "Downloading $1…"
  if need curl; then curl -fL --progress-bar "$BASE/$1" -o "$TMP/$1"
  elif need wget; then wget -q --show-progress "$BASE/$1" -O "$TMP/$1"
  else die "please install curl or wget first"; fi
}
sudo_() { if [ "$(id -u)" = 0 ]; then "$@"; else need sudo || die "sudo is needed to install the package"; sudo "$@"; fi; }

case "$(uname -s)" in
  Linux)
    case "$(uname -m)" in x86_64|amd64) ;; *) die "only 64-bit Intel/AMD (x86_64) Linux is supported for now";; esac
    if [ -n "${DOCS_DATA_APPIMAGE:-}" ]; then :
    elif need apt-get && need dpkg; then
      fetch DocsAndData-linux-amd64.deb
      say "Installing (asks for your password)…"
      chmod 644 "$TMP/DocsAndData-linux-amd64.deb"
      sudo_ apt-get install -y "$TMP/DocsAndData-linux-amd64.deb"
      say "✓ Docs & Data is installed. Open it from your applications menu, or run: data-docs"; exit 0
    elif need dnf || need zypper || need yum; then
      fetch DocsAndData-linux-x86_64.rpm
      say "Installing (asks for your password)…"
      if need dnf; then sudo_ dnf install -y "$TMP/DocsAndData-linux-x86_64.rpm"
      elif need zypper; then sudo_ zypper --non-interactive install --allow-unsigned-rpm "$TMP/DocsAndData-linux-x86_64.rpm"
      else sudo_ yum install -y "$TMP/DocsAndData-linux-x86_64.rpm"; fi
      say "✓ Docs & Data is installed. Open it from your applications menu, or run: data-docs"; exit 0
    fi
    # anything else: the AppImage in ~/Applications, with a menu entry (no password needed)
    fetch DocsAndData-linux-x86_64.AppImage
    DEST="$HOME/Applications"; mkdir -p "$DEST" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/128x128/apps"
    mv "$TMP/DocsAndData-linux-x86_64.AppImage" "$DEST/DocsAndData.AppImage"
    chmod +x "$DEST/DocsAndData.AppImage"
    ICON="$HOME/.local/share/icons/hicolor/128x128/apps/docs-data.png"
    curl -fsSL "https://raw.githubusercontent.com/$REPO/main/linux/src-tauri/icons/128x128.png" -o "$ICON" 2>/dev/null || true
    cat > "$HOME/.local/share/applications/docs-data.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Docs & Data
Comment=Spreadsheets, documents, PDFs and data in tabs
Exec="$DEST/DocsAndData.AppImage" %F
Icon=docs-data
Categories=Office;
MimeType=text/csv;text/tab-separated-values;application/json;text/markdown;application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;application/vnd.openxmlformats-officedocument.wordprocessingml.document;
EOF
    need update-desktop-database && update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
    need fusermount || need fusermount3 || say "Note: AppImages need FUSE 2 (package libfuse2 or fuse2)."
    say "✓ Docs & Data is in $DEST and your applications menu"
    ;;
  Darwin)
    fetch DocsAndData-macos.dmg
    say "Installing…"
    MNT="$TMP/mnt"; mkdir -p "$MNT"
    hdiutil attach -quiet -nobrowse -readonly -mountpoint "$MNT" "$TMP/DocsAndData-macos.dmg"
    DEST=/Applications; [ -w "$DEST" ] || DEST="$HOME/Applications"; mkdir -p "$DEST"
    rm -rf "$DEST/Docs & Data.app"
    ditto "$MNT/Docs & Data.app" "$DEST/Docs & Data.app"
    hdiutil detach -quiet "$MNT" || true
    xattr -dr com.apple.quarantine "$DEST/Docs & Data.app" 2>/dev/null || true
    /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST/Docs & Data.app" 2>/dev/null || true
    say "✓ Docs & Data is in $DEST"
    open "$DEST/Docs & Data.app" || true
    ;;
  *) die "on Windows, run in PowerShell:  irm https://raw.githubusercontent.com/$REPO/main/install.ps1 | iex" ;;
esac
