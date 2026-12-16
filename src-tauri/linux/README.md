# Linux desktop files

- `opendraft.desktop` is the **template** Tauri renders into the desktop entry
  of the `.deb` and `.rpm` (`desktopTemplate` in `src-tauri/tauri.linux.conf.json`).
  The AppImage is built from the `.deb`'s files, so it carries the same entry.
  The placeholders are Tauri's: `exec` is the binary name, `categories` comes
  from `bundle.category`, and `mime_type` is every file association's
  `mimeType` joined with `;`.
- `opendraft-mime.xml` defines OpenDraft's own MIME types. Every package
  installs it to `/usr/share/mime/packages/opendraft.xml`.

## The entry the packages install

If you package OpenDraft yourself (Flatpak, AUR, a distribution package),
install this as `/usr/share/applications/opendraft.desktop` alongside
`opendraft-mime.xml`:

```ini
[Desktop Entry]
Categories=Office;
Comment=OpenDraft - Professional Screenwriting Application
Exec=opendraft %F
StartupWMClass=opendraft
Icon=opendraft
Name=OpenDraft
Terminal=false
Type=Application
MimeType=application/x-opendraft;application/x-fdx;text/x-fountain;application/x-fadein;application/x-open-screenplay-format;application/x-highland;application/x-writerduet;application/x-celtx;
```

`frontend/src/utils/desktopAssociations.test.ts` checks that this entry is what
the template renders to, so the two can't drift apart.
