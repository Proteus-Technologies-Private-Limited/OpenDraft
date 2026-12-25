#!/usr/bin/env node
// Builds the Finder or Explorer script preview (src-tauri/preview) ahead of a
// release build. The preview is an extra: if it fails to build, the release
// goes on without it rather than stopping the whole macOS or Windows build.
// The platform config then loses the preview's build step and the bundle
// entries that need its files, and a warning says so on the run's summary.
// When it builds, nothing changes: Tauri's own bundle step builds it again
// from cargo's cache and signs it as it always does.
//
// usage: node .github/scripts/build-system-preview.mjs <target triple>
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const target = process.argv[2] ?? '';
const tauri = fileURLToPath(new URL('../../src-tauri', import.meta.url));
const windows = process.platform === 'win32';
const [command, args] = windows
  ? ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'preview/build-windows.ps1']]
  : ['bash', ['preview/build-macos.sh']];

const env = { ...process.env, ...(target ? { TAURI_ENV_TARGET_TRIPLE: target } : {}) };
const built = spawnSync(command, args, { cwd: tauri, env, stdio: 'inherit' });
if (built.status === 0) {
  console.log('Script preview built.');
  process.exit(0);
}

const file = join(tauri, windows ? 'tauri.windows.conf.json' : 'tauri.macos.conf.json');
const cfg = JSON.parse(readFileSync(file, 'utf8'));
delete cfg.build?.beforeBundleCommand;
if (windows) {
  const wix = cfg.bundle?.windows?.wix;
  if (wix) {
    wix.fragmentPaths = (wix.fragmentPaths ?? []).filter((f) => f !== 'preview.wxs');
    wix.componentRefs = (wix.componentRefs ?? []).filter((c) => c !== 'OpenDraftPreview');
  }
  // nsis-hooks.nsh installs the handler only when its DLL exists.
} else {
  delete cfg.bundle?.macOS?.files?.['PlugIns/OpenDraftPreview.appex'];
}
writeFileSync(file, JSON.stringify(cfg, null, 2));
const where = windows ? 'Explorer' : 'Finder';
console.log(`::warning title=Script preview left out::The ${where} script preview failed to build (exit ${built.status ?? built.signal}); this release is built without it.`);
