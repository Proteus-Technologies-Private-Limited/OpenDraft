# Script previews in Finder and Explorer

Shows a script in Quick Look (press Space in Finder) and in Explorer's preview
pane, without opening OpenDraft. It covers `.odraft`, `.fdx`, `.fountain`,
`.fadein`, `.highland`, `.osf`, `.wdz` and `.celtx`.

- `src/` is one small Rust library that both systems load. `parse` works out the
  format from the file's contents and reads it into a title page and a list of
  elements. `to_html` draws them for Quick Look and `to_rtf` for the rich-text
  control in Explorer.
- `macos/` is the Quick Look extension around it. `build-macos.sh` builds and
  signs `dist/OpenDraftPreview.appex`.
- `src/windows_handler.rs` is the Explorer preview handler. `build-windows.ps1`
  builds, and in a release signs, `dist\opendraft_preview.dll`.

Tauri runs the build scripts before it bundles the app (`beforeBundleCommand` in
`tauri.macos.conf.json` and `tauri.windows.conf.json`), so no release step calls
them. `nsis-hooks.nsh` and `preview.wxs` register the Windows handler, and
`Info.plist` names the file types for macOS.

## Why it does not use the app's importers

Those are TypeScript and need a web view. The system starts a preview for every
file someone selects, in a process with little memory, so it has to answer at
once. The reader here knows only what a preview shows. It leaves out notes,
sections, comments, images and custom formats, and lays every script out as a
standard screenplay.

The two cannot drift apart unnoticed. `tests/fixtures/` holds a script in each
format and `tests/expected/` the elements the **app** reads from it, written by
`frontend/src/utils/systemPreviews.test.ts`. `cargo test` compares the same
files with what this reader finds. After a deliberate change to an importer:

```bash
cd frontend && npx vitest run src/utils/systemPreviews.test.ts -u
cd ../src-tauri/preview && cargo test
```

## Trying it

```bash
cargo test                                    # on Windows, also opens the pane
cargo test --test explorer -- --ignored       # Windows, with OpenDraft installed
qlmanage -p script.fountain                   # macOS, with OpenDraft installed
pluginkit -m -v -p com.apple.quicklook.preview | grep -i opendraft
```

Set `PREVIEW_HOLD=5000` to keep the Windows test's window open for five seconds
at each step.

## Limits

- The Mac App Store build leaves the extension out. The store needs an App ID
  and a provisioning profile for `com.proteus.opendraft.preview` first; see
  `docs/RELEASE.md`.
- Previews on a Mac need macOS 12 or later. Older systems ignore the extension.
- Another app can offer previews of the same type. On Windows, the app that
  opens the file type wins. On a Mac, the choice is in System Settings, under
  Quick Look extensions.
