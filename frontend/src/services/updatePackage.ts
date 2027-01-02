import type { AvailableUpdate, UpdateChannel } from './updateCheck';

export type UpdateFormat = 'DMG' | 'EXE' | 'MSI' | 'AppImage' | 'DEB' | 'RPM';

export async function installedFormat(channel: UpdateChannel): Promise<UpdateFormat | undefined> {
  if (channel === 'dmg') return 'DMG';
  if (channel !== 'win' && channel !== 'linux') return;
  try {
    const { getBundleType } = await import('@tauri-apps/api/app');
    const bundle = await getBundleType();
    if (channel === 'win') {
      if (bundle === 'nsis') return 'EXE';
      if (bundle === 'msi') return 'MSI';
    } else {
      if (bundle === 'appimage') return 'AppImage';
      if (bundle === 'deb') return 'DEB';
      if (bundle === 'rpm') return 'RPM';
    }
  } catch {
    // Unbundled builds may not identify a package. Offer the release page.
  }
}

// Resolve for this installation even when another package populated the cache.
export function forInstallation(
  update: AvailableUpdate, channel: UpdateChannel, format?: UpdateFormat,
): AvailableUpdate {
  if (channel === 'dmg') return { ...update, format };
  if (channel !== 'win' && channel !== 'linux') return update;
  const base = 'https://github.com/Proteus-Technologies-Private-Limited/OpenDraft/releases';
  const v = update.version;
  if (!/^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(v)) return { version: v, url: base };
  const prefix = `OpenDraft_${v}_`;
  const stable = !v.includes('-');
  const files = {
    EXE: prefix + 'x64-setup.exe',
    MSI: stable && prefix + 'x64_en-US.msi',
    AppImage: prefix + 'amd64.AppImage',
    DEB: stable && prefix + 'amd64.deb',
    RPM: stable && `OpenDraft-${v}-1.x86_64.rpm`,
  };
  const file = format && format !== 'DMG' && files[format];
  if (!file) return { version: v, url: `${base}/tag/v${v}` };
  return { version: v, format, url: `${base}/download/v${v}/${file}` };
}
