import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Cdp, displayInputPoint, flatFeature, imeShown, physicalDisplays, pngImage, rotationLock, showKeyboard, supportedStates, waitFor, windowInputFrame } from './protocol.mjs';
import * as probes from './probes.mjs';
import { keyboardPlacementChecks } from './keyboard.mjs';
import { tableReadChecks } from './tableRead.mjs';

const [variant, serial] = process.argv.slice(2);
assert(['debug', 'minified'].includes(variant), 'Choose debug or minified');
assert(/^emulator-\d+$/.test(serial ?? ''), 'Only an explicit emulator serial is accepted; physical devices are refused');
const pkg = 'com.proteus.opendraft';
const sdk = process.env.ANDROID_HOME;
assert(sdk, 'ANDROID_HOME is required');
const adbPath = join(sdk, 'platform-tools/adb');
const output = resolve('test-script/output/android-fold-evidence', variant);
const artifact = resolve('test-script/output/android-fold-apk', variant);
mkdirSync(output, { recursive: true });
const adb = (args, binary = false) => execFileSync(adbPath, ['-s', serial, ...args], { encoding: binary ? undefined : 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });
const shell = (...args) => adb(['shell', ...args]).trim();
assert.equal(shell('getprop', 'ro.kernel.qemu'), '1', 'Refusing to clear app data outside an emulator');
const build = JSON.parse(readFileSync(join(artifact, 'build.json'), 'utf8'));
assert.equal(build.variant, variant);
assert.equal(build.sha256, createHash('sha256').update(readFileSync(join(artifact, 'test-only.apk'))).digest('hex'), 'APK does not match staged evidence');
const evidence = { build, serial, phases: [], closedDialogs: [], status: 'running' };
const clients = [];
const forwards = [];
let lastPid;
let mainClient;
let previousRotation;
const previous = {};
const settings = [ ['system', 'accelerometer_rotation'], ['system', 'user_rotation'], ['secure', 'show_ime_with_hard_keyboard'], ['secure', 'tts_default_synth'] ];
const capture = label => {
  const captures = [];
  for (const display of physicalDisplays(shell('dumpsys', 'SurfaceFlinger', '--display-id'))) {
    try {
      const image = pngImage(adb(['exec-out', 'screencap', '-p', '-d', display], true));
      const file = `${label}-display-${display}.png`;
      writeFileSync(join(output, file), image.data);
      captures.push({ display, file, width: image.width, height: image.height });
    } catch { /* An inactive physical display may not support capture. */ }
  }
  assert(captures.length, `No valid display screenshot for ${label}`);
  return captures;
};
const startMain = () => shell('am', 'start', '-W', '-n', `${pkg}/.MainActivity`);
const overrideState = id => {
  const result = shell('cmd', 'device_state', 'state', String(id));
  assert(!/Exception|Error:|not supported/i.test(result), result);
};
async function targets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) });
  assert(response.ok, `CDP target discovery returned ${response.status}`);
  return response.json();
}
async function connect(exclude = new Set()) {
  const sockets = shell('cat', '/proc/net/unix').match(/webview_devtools_remote_\d+/g) ?? [];
  assert(sockets.length, 'No inspectable app WebView: CI hook or startup failed');
  const pids = shell('pidof', pkg).split(/\s+/);
  const socket = [...new Set(sockets)].find(s => pids.includes(s.split('_').at(-1)));
  assert(socket, 'No WebView socket belongs to the OpenDraft process');
  const port = Number(adb(['forward', 'tcp:0', `localabstract:${socket}`]).trim());
  assert(port > 0, 'ADB did not allocate a forwarding port');
  forwards.push(port);
  const page = await waitFor('OpenDraft WebView target', async () => (await targets(port)).find(p => p.type === 'page'
    && !exclude.has(p.id) && /^(https?:\/\/tauri\.localhost|tauri:\/\/localhost)/.test(p.url) && !p.url.includes('splash')));
  const client = await Cdp.connect(page.webSocketDebuggerUrl);
  clients.push(client);
  return { client, page, port };
}
async function phase(label, client, predicate = () => true, { stopped = false } = {}) {
  const data = await waitFor(label, async () => {
    const s = await client.evaluate(probes.snapshot);
    evidence.lastObserved = { label, ...s };
    const ready = stopped ? s.native?.status === 'pending' && s.native.active === false
      : s.native?.status === 'available' && s.native.active === true;
    return ready && predicate(s) ? s : false;
  });
  for (const [name, okay] of Object.entries(data.invariants)) assert(okay, `${label}: ${name} was lost`);
  assert.equal(data.pendingReflows.length, 0, `${label}: a pending/inactive snapshot triggered a reflow`);
  evidence.phases.push({ label, ...data, captures: capture(label) });
  writeFileSync(join(output, 'report.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(`${label}: native=${data.native.feature?.orientation ?? 'none'}, confirmed=${data.native.confirmed}`);
  return data;
}
try {
  const statesText = shell('cmd', 'device_state', 'print-states');
  writeFileSync(join(output, 'supported-states.txt'), statesText + '\n');
  const states = supportedStates(statesText);
  evidence.states = states;
  evidence.androidRelease = shell('getprop', 'ro.build.version.release');
  evidence.api = shell('getprop', 'ro.build.version.sdk');
  writeFileSync(join(output, 'webview-provider.txt'), shell('dumpsys', 'webviewupdate'));
  for (const [space, key] of settings) previous[`${space}/${key}`] = shell('settings', 'get', space, key);
  previousRotation = rotationLock(shell('wm', 'user-rotation'));
  shell('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  overrideState(states.closed.id);
  shell('wm', 'user-rotation', 'lock', '0');
  const install = adb(['install', '-r', '-t', join(artifact, 'test-only.apk')]);
  assert(install.includes('Success'), install);
  assert.equal(shell('pm', 'clear', pkg), 'Success');
  shell('settings', 'put', 'secure', 'tts_default_synth', pkg);
  shell('am', 'force-stop', pkg);
  startMain();
  await waitFor('native process', async () => { try { lastPid = shell('pidof', pkg).split(/\s+/)[0]; return lastPid; } catch { return false; } });
  const main = await waitFor('app WebView socket', async () => connect());
  mainClient = main.client;
  await waitFor('real editor and native bridge', () => main.client.evaluate(probes.initialize, 'main'));
  await waitFor('writing-pad draft', () => main.client.evaluate(probes.seedPad));
  const cold = await phase('cold-cover', main.client);
  // Capability can be true on a cold cover only if this OEM already supplied
  // FoldingFeature evidence. Never force it from a model or a small window.
  evidence.coldCoverConfirmed = cold.native.confirmed;
  if (!cold.native.confirmed && Math.max(cold.browserSignals.segments ?? 0, cold.browserSignals.legacySegments ?? 0) < 2) {
    assert(!cold.classes.includes('foldable'), 'Cold cover size alone invented foldable capability');
  }

  overrideState(evidence.states.open.id);
  await phase('open', main.client, s => flatFeature(s) && s.classes.includes('foldable') && s.classes.includes('wide')
    && !s.classes.includes('fold-book') && !s.classes.includes('fold-laptop')
    && (s.viewport.width > cold.viewport.width + 100 || s.viewport.height > cold.viewport.height + 100));
  overrideState(evidence.states.half.id);
  const half = await phase('half-open', main.client, s => s.native.feature?.folded && s.classes.includes(s.native.feature.orientation === 'vertical' ? 'fold-book' : 'fold-laptop'));

  shell('wm', 'user-rotation', 'lock', '1');
  await waitFor('WindowManager rotation lock', async () => rotationLock(shell('wm', 'user-rotation')).join(' ') === 'lock 1');
  const rotated = await phase('rotated', main.client, s => s.native.feature?.folded && s.native.feature.orientation !== half.native.feature.orientation
    && s.classes.includes(s.native.feature.orientation === 'vertical' ? 'fold-book' : 'fold-laptop'));

  const point = await waitFor('keyboard-enabled writing field', () => main.client.evaluate(probes.prepareKeyboard));
  // WebView script focus alone does not reliably request Android's IME. Only
  // tap while it is hidden, so the tap cannot land on the overlay keyboard.
  const inputFrame = () => {
    const dump = shell('dumpsys', 'window', '-a', 'windows');
    writeFileSync(join(output, 'tap-window.txt'), dump);
    evidence.inputWindow = windowInputFrame(dump, `${pkg}/${pkg}.MainActivity`);
    return evidence.inputWindow;
  };
  await showKeyboard({ shell, pkg, closed: evidence.closedDialogs, tap: () => {
    const current = inputFrame();
    const tap = displayInputPoint(point, current);
    evidence.keyboardTap = { frame: current, point, ...tap };
    shell('input', '-d', String(tap.displayId), 'tap', String(tap.x), String(tap.y));
  } });
  const frame = evidence.inputWindow ?? inputFrame();
  await waitFor('writing-pad caret restored after the native tap', () => main.client.evaluate(probes.finishKeyboardPreparation));
  // Android's bulk `input text` can outrun WebView key dispatch; acknowledge each
  // character in the real controlled field before sending the next key.
  let expected = (await main.client.evaluate(probes.snapshot)).input.value;
  for (const character of 'nativekeys') {
    shell('input', '-d', String(frame.displayId), 'text', character);
    expected += character;
    await waitFor(`Android key committed into the pad (${expected.length})`, async () => {
      evidence.lastObserved = { label: 'native-key-input', ...await main.client.evaluate(probes.snapshot) };
      return main.client.evaluate(probes.acceptTypedPad, expected);
    });
  }
  const placement = await waitFor('pad above native keyboard', () => main.client.evaluate(probes.keyboardPlacement));
  evidence.keyboardVisiblePlacement = placement;
  await phase('keyboard-visible', main.client);
  writeFileSync(join(output, 'input-method-visible.txt'), shell('dumpsys', 'input_method'));
  shell('input', '-d', String(frame.displayId), 'keyevent', 'KEYCODE_BACK');
  await waitFor('soft keyboard dismissed', async () => !imeShown(shell('dumpsys', 'input_method')));
  await phase('keyboard-dismissed', main.client);

  await main.client.evaluate(probes.watchPendingReflows);
  shell('input', '-d', String(frame.displayId), 'keyevent', 'KEYCODE_HOME');
  const heldClass = rotated.native.feature.orientation === 'vertical' ? 'fold-book' : 'fold-laptop';
  await phase('background-stopped', main.client, s => s.classes.includes(heldClass), { stopped: true });
  overrideState(evidence.states.open.id);
  await phase('background-posture-changed', main.client, s => s.classes.includes(heldClass), { stopped: true });
  startMain();
  await phase('resumed-after-posture-change', main.client, s => flatFeature(s)
    && !s.classes.includes('fold-book') && !s.classes.includes('fold-laptop'));
  await main.client.evaluate(probes.stopWatchingPendingReflows);

  const before = new Set((await targets(main.port)).map(p => p.id));
  await main.client.evaluate(probes.openExtraWindow);
  const extra = await waitFor('extra Activity WebView', () => connect(before));
  await waitFor('extra window editor and bridge', () => extra.client.evaluate(probes.initialize, 'extra'));
  await waitFor('extra window writing pad', () => extra.client.evaluate(probes.seedPad));
  const second = await phase('extra-window', extra.client);
  assert.notEqual(second.token, cold.token, 'Extra window reused the main document context');
  writeFileSync(join(output, 'activities.txt'), shell('dumpsys', 'activity', 'activities'));
  assert(shell('dumpsys', 'activity', 'activities').includes('WindowActivity1'), 'No real extra Android Activity was opened');
  startMain();
  const returned = await phase('main-after-extra-window', main.client);
  assert.equal(returned.token, cold.token, 'Main document was recreated');

  overrideState(evidence.states.closed.id);
  await phase('folded-back', main.client, s => s.native.confirmed && s.classes.includes('phone')
    && !s.classes.includes('fold-book') && !s.classes.includes('fold-laptop'));
  evidence.keyboardPlacement = await keyboardPlacementChecks({ client: main.client, shell, capture, pkg, closed: evidence.closedDialogs });
  overrideState(evidence.states.open.id);
  await waitFor('open viewport for Table Read', () => main.client.evaluate(() => document.documentElement.classList.contains('wide')));
  evidence.tableRead = await tableReadChecks({ client: main.client, shell, startMain, capture });
  evidence.status = 'passed';
} catch (error) {
  evidence.status = 'failed'; evidence.error = error.stack ?? String(error);
  if (mainClient) try { evidence.failureSnapshot = await mainClient.evaluate(probes.snapshot); } catch { /* WebView may have exited. */ }
  try { capture('failure'); } catch { /* Process/emulator may have exited. */ }
  for (const [name, command] of [['window-manager', ['dumpsys', 'window']], ['display', ['dumpsys', 'display']], ['rotation-lock', ['wm', 'user-rotation']]]) {
    try { writeFileSync(join(output, `${name}.txt`), shell(...command)); } catch { /* retain other evidence */ }
  }
  throw error;
} finally {
  writeFileSync(join(output, 'report.json'), JSON.stringify(evidence, null, 2) + '\n');
  try { writeFileSync(join(output, 'crashes.txt'), adb(['logcat', '-b', 'crash', '-d'])); } catch { /* retain other evidence */ }
  if (lastPid) try { writeFileSync(join(output, 'app-logcat.txt'), adb(['logcat', '-d', '--pid', lastPid])); } catch { /* retain report */ }
  for (const client of clients) client.close();
  for (const port of forwards) try { adb(['forward', '--remove', `tcp:${port}`]); } catch { /* already closed */ }
  for (const [space, key] of settings) {
    const value = previous[`${space}/${key}`];
    if (value === undefined) continue;
    try { shell('settings', value === 'null' ? 'delete' : 'put', space, key, ...(value === 'null' ? [] : [value])); } catch { /* emulator teardown */ }
  }
  if (previousRotation) try { shell('wm', 'user-rotation', ...previousRotation); } catch { /* emulator teardown */ }
  try { shell('cmd', 'device_state', 'state', 'reset'); } catch { /* emulator teardown */ }
  try { shell('am', 'force-stop', pkg); } catch { /* emulator teardown */ }
}
