# Flathub

Files for publishing Docs & Data on [Flathub](https://flathub.org), the app store built into GNOME Software, KDE Discover and most Linux distributions.

- `io.github.pokharel997.Docs-and-Data.yml`: the Flatpak build. It repackages the `.deb` from a GitHub release.
- `io.github.pokharel997.Docs-and-Data.metainfo.xml`: the store listing (description, screenshots, releases).

The app ID `io.github.pokharel997.Docs-and-Data` proves ownership through the GitHub account Pokharel997.

## Before submitting

1. The licence (GPL-3.0-or-later, in `LICENSE`) is already set in the metainfo file.
2. **Publish a release** with a plain version tag (e.g. `v1.0.0`), so `DocsAndData-linux-amd64.deb` exists.
3. In the `.yml`, set the release `url` and its `sha256`:
   ```sh
   curl -fsSL -o app.deb https://github.com/Pokharel997/Docs-and-Data/releases/download/v1.0.0/DocsAndData-linux-amd64.deb
   sha256sum app.deb
   ```
4. Make sure `<releases>` in the metainfo lists that version.

## Submitting

1. Fork https://github.com/flathub/flathub on GitHub (untick "Copy the master branch only").
2. Clone your fork and branch from `new-pr`:
   ```sh
   git clone --branch=new-pr git@github.com:Pokharel997/flathub.git && cd flathub
   git checkout -b docs-and-data new-pr
   cp ../Docs-and-Data/flatpak/io.github.pokharel997.Docs-and-Data.* .
   git add . && git commit -m "Add io.github.pokharel997.Docs-and-Data" && git push -u origin docs-and-data
   ```
3. Open a pull request **against the `new-pr` branch** of flathub/flathub, titled `Add io.github.pokharel997.Docs-and-Data`.
4. Reviewers comment on the PR. Once merged you get a repository `flathub/io.github.pokharel997.Docs-and-Data`, and the app appears on flathub.org within a few hours.
5. Verify the app (the blue tick) at https://flathub.org/developer-portal by logging in with GitHub.

**Things reviewers may ask about:**
- **`--filesystem=home`**: Docs & Data opens, saves, renames and watches files and browses whole folders, like a file manager. Explain that.
- **Building from source** instead of repackaging the `.deb`: this means generating the Rust and npm sources with `flatpak-builder-tools` (`flatpak-cargo-generator.py`, `flatpak-node-generator`). Ask Claude to set this up if they require it.

## Each new release

The repository `flathub/io.github.pokharel997.Docs-and-Data` gets a PR (from Flathub's bot, or by hand) changing the `.deb` url and `sha256`, plus a new `<release>` line in the metainfo. Merging it updates everyone. Flatpak installs don't use the app's own updater.

## Test locally (Linux)

```sh
flatpak install -y flathub org.flatpak.Builder
flatpak run org.flatpak.Builder --user --install --install-deps-from=flathub --force-clean build io.github.pokharel997.Docs-and-Data.yml
flatpak run io.github.pokharel997.Docs-and-Data
flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest io.github.pokharel997.Docs-and-Data.yml
```

**Limits inside Flatpak:** the browser extension can't reach the sandboxed app, and opening old `.doc`/`.rtf`/`.odt` files needs LibreOffice, which isn't in the sandbox. Everything else works the same.
