import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeWakeLocks, bridgeKept, Cdp, closeOtherAppDialogs, displayInputPoint, errorDialogPackages, flatFeature, imeShown, physicalDisplays, pngImage, rotationLock, showKeyboard, supportedStates, tableReadMediaState, tableReadServiceReady, waitFor, windowInputFrame } from './protocol.mjs';

test('parses Android 15 named playback states and older numeric states', () => {
  for (const state of ['PLAYING(3)', '3']) {
    assert.deepEqual(tableReadMediaState(`OpenDraft Table Read\n state=PlaybackState {state=${state}, position=-1}\n metadata: size=4, description=Table Read, 9 / 20, null`), { state: 3, line: 9, total: 20 });
  }
  assert.equal(tableReadMediaState('OpenDraft Table Read\nstate=PlaybackState {state=PAUSED(2)}').state, 2);
  assert.deepEqual(tableReadMediaState('No active sessions'), { state: null, line: null, total: null });
});

test('validates compiled foreground-service masks as well as source enum names', () => {
  const manifest = type => '<manifest>' + ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'WAKE_LOCK']
    .map(name => `<uses-permission android:name="android.permission.${name}"/>`).join('')
    + `<application><service android:name="com.proteus.opendraft.TableReadService" android:exported="false" android:foregroundServiceType="${type}"/></application></manifest>`;
  for (const type of ['mediaPlayback', '0x00000002', '2', 'mediaPlayback|dataSync']) assert(tableReadServiceReady(manifest(type)));
  for (const type of ['dataSync', '0x00000001', '', 'garbage']) assert(!tableReadServiceReady(manifest(type)));
  assert(!tableReadServiceReady(manifest('2').replace('exported="false"', 'exported="true"')));
  assert(!tableReadServiceReady(manifest('2').replace('android.permission.WAKE_LOCK', 'other.permission')));
});

test('checks active wake locks without mistaking released history for a leak', () => {
  const history = "Wake Locks: size=0\n\nSuspend Blockers: size=1\nWakeLockLog:\n RELEASE OpenDraft:TableRead\n";
  assert(!activeWakeLocks(history).includes('OpenDraft:TableRead'));
  assert(activeWakeLocks(history.replace('size=0\n', "size=1\n  PARTIAL_WAKE_LOCK 'OpenDraft:TableRead'\n")).includes('OpenDraft:TableRead'));
  assert.throws(() => activeWakeLocks('unknown power format'), /section/);
});

test('discovers state IDs by names and excludes rear-display states', () => {
  const data = "Supported states: [DeviceState{identifier=4, name='CLOSED'}, DeviceState{identifier=8, name='HALF_OPENED'}, DeviceState{identifier=12, name='OPENED'}, DeviceState{identifier=15, name='REAR_DISPLAY'}]";
  assert.deepEqual(Object.fromEntries(Object.entries(supportedStates(data)).map(([k,v]) => [k,v.id])), { closed: 4, half: 8, open: 12 });
  assert.equal(supportedStates('2: FOLDED\n3: HALF_OPEN\n7: UNFOLDED\n').open.id, 7);
  assert.throws(() => supportedStates('0: DEFAULT\n'), /distinct/);
  assert.throws(() => supportedStates('0: CLOSED\n1: HALF_OPENED\n2: OPENED\n4: OPEN\n'), /Ambiguous/);
});
test('requires the actual native snapshot class and method to survive R8', () => {
  const map = 'com.proteus.opendraft.FoldPostureBridge -> com.proteus.opendraft.FoldPostureBridge:\n    1:2:java.lang.String snapshot():34:35 -> snapshot\nother.Class -> a:\n    void x() -> x\n';
  assert(bridgeKept(map));
  assert(!bridgeKept(map.replace('-> snapshot', '-> a')));
  assert(!bridgeKept(map.replace('-> com.proteus.opendraft.FoldPostureBridge:', '-> a:')));
  assert(!bridgeKept('unrelated.Class -> unrelated.Class:\n    java.lang.String snapshot() -> snapshot\n'));
});
test('keyboard visibility needs explicit InputMethodManager evidence', () => {
  assert(imeShown('mShowRequested=true mInputShown=true'));
  assert(!imeShown('mShowRequested=true mInputShown=false'));
  assert(imeShown('isInputViewShown: true'));
  assert.throws(() => imeShown('visualViewport.height=300'), /cannot establish/);
});
test('flat readiness requires fresh positive native FoldingFeature evidence', () => {
  const native = { status: 'available', active: true, confirmed: true, feature: { folded: false } };
  assert(flatFeature({ native }));
  for (const change of [{ feature: null }, { feature: undefined }, { feature: { folded: true } },
    { active: false }, { status: 'pending' }, { confirmed: false }]) {
    assert(!flatFeature({ native: { ...native, ...change } }));
  }
  assert(!flatFeature(null));
});
test('native field taps use the visible app window frame and logical display', () => {
  const app = 'com.proteus.opendraft/com.proteus.opendraft.MainActivity';
  const dump = `Window #0 Window{ime u0 InputMethod}:
    mDisplayId=0 mHasSurface=true isVisible=true
    Frames: frame=[0,1400][1840,2208]
  Window #1 Window{app u0 ${app}}:
    mDisplayId=3 mHasSurface=true isVisible=true
    Frames: parent=[0,0][2208,1840] display=[0,0][2208,1840] frame=[120,80][1720,1680] last=[0,0][1600,1600]
  Window #2 Window{other u0 com.other/.Main}:
    mDisplayId=0 mHasSurface=true isVisible=true
    Frames: frame=[0,0][2208,1840]`;
  const frame = windowInputFrame(dump, app);
  assert.deepEqual(frame, { displayId: 3, left: 120, top: 80, width: 1600, height: 1600 });
  assert.deepEqual(displayInputPoint({ x: 390, y: 800 }, frame), { x: 510, y: 880, displayId: 3 });
  assert.throws(() => displayInputPoint({ x: 1600, y: 100 }, frame), /outside/);
  assert.throws(() => displayInputPoint({ x: NaN, y: 100 }, frame), /outside/);
  assert.throws(() => windowInputFrame(dump + dump, app), /Expected one visible/);
  assert.throws(() => windowInputFrame(dump.replace('frame=[120,80][1720,1680]', ''), app), /no display\/frame/);
  assert.throws(() => windowInputFrame(dump.replace('frame=[120,80][1720,1680]', 'frame=[120,80][120,80]'), app), /empty/);
});
const LAUNCHER = 'com.google.android.apps.nexuslauncher';
const APP = 'com.proteus.opendraft';
/** An emulator with a field, a keyboard and, over them, an error dialog for `dialog`. */
function device({ dialog = null, ignoresTaps = false } = {}) {
  const state = { dialog, keyboard: false, taps: 0, stopped: [] };
  const shell = (...args) => {
    if (args[1] === 'input_method') return `mInputShown=${state.keyboard}`;
    if (args[1] === 'force-stop') { state.stopped.push(args[2]); if (state.dialog === args[2]) state.dialog = null; return ''; }
    return `  Window #5 Window{fe0f42 u0 StatusBar}:\n${state.dialog ? `  Window #6 Window{b4a9048 u0 Application Not Responding: ${state.dialog}}:
    WindowStateAnimator{deed33c Application Not Responding: ${state.dialog}}:\n` : ''}  Window #9 Window{8cebcf0 u0 ${APP}/${APP}.MainActivity}:\n`;
  };
  const tap = () => { state.taps++; if (!state.dialog && !ignoresTaps) state.keyboard = true; };
  return { state, shell, tap };
}
test('finds whose error dialog Android is showing', () => {
  assert.deepEqual(errorDialogPackages(device({ dialog: LAUNCHER }).shell('dumpsys', 'window')), [LAUNCHER]);
  assert.deepEqual(errorDialogPackages(`  Window #3 Window{a1 u0 Application Error: ${APP}}:\n`), [APP]);
  assert.deepEqual(errorDialogPackages(device().shell('dumpsys', 'window')), []);
});
test("closes another app's dialog before tapping a field for the keyboard", async () => {
  const { state, shell, tap } = device({ dialog: LAUNCHER }); const closed = [];
  await showKeyboard({ shell, pkg: APP, tap, closed }, { timeout: 500, interval: 1 });
  assert.deepEqual([closed, state.stopped, state.taps], [[LAUNCHER], [LAUNCHER], 1]);
});
test('taps again only when a dialog may have taken the tap', async () => {
  const late = device(); const closed = [];
  await showKeyboard({ shell: late.shell, pkg: APP, closed, tap: () => {
    if (!late.state.taps) late.state.dialog = LAUNCHER;
    late.tap();
  } }, { timeout: 500, interval: 1 });
  assert.equal(late.state.taps, 2);
  const deaf = device({ ignoresTaps: true });
  await assert.rejects(showKeyboard({ shell: deaf.shell, pkg: APP, tap: deaf.tap, closed }, { timeout: 40, interval: 1 }), /soft keyboard did not become ready/);
  assert.equal(deaf.state.taps, 1);
});
test("never closes the app's own error dialog", async () => {
  const own = device({ dialog: APP });
  assert.throws(() => closeOtherAppDialogs({ shell: own.shell, pkg: APP }), /not responding/);
  await assert.rejects(showKeyboard({ shell: own.shell, pkg: APP, tap: own.tap }, { timeout: 20, interval: 1 }), /opendraft stopped or is not responding/);
  assert.deepEqual([own.state.stopped, own.state.taps], [[], 0]);
});
class Socket extends EventTarget {
  sent = [];
  send(value) { this.sent.push(JSON.parse(value)); }
  reply(id, value) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id, ...value }) })); }
  close() { this.dispatchEvent(new Event('close')); }
}
test('rotation uses the WindowManager lock command and preserves its original mode', () => {
  assert.deepEqual(rotationLock('lock 1\n'), ['lock', '1']);
  assert.deepEqual(rotationLock('free\n'), ['free']);
  assert.throws(() => rotationLock('lock 9'), /Unrecognized/);
});
test('multi-display screenshots keep exact IDs and remove only stdout before PNG bytes', () => {
  assert.deepEqual(physicalDisplays('Display 4619827259835644672 (HWC display 0)\nDisplay 4619827551948147201 (HWC display 1)'), ['4619827259835644672', '4619827551948147201']);
  const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aKJ0AAAAASUVORK5CYII=', 'base64');
  const parsed = pngImage(Buffer.concat([Buffer.from('[Warning] Multiple displays were found\n'), original]));
  assert.deepEqual(parsed.data, original);
  assert.equal(parsed.width, 1); assert.equal(parsed.height, 1);
  assert.throws(() => pngImage(original.subarray(0, 32)), /incomplete/);
  assert.throws(() => pngImage(Buffer.from('screencap failed')), /not PNG/);
});
test('CDP correlates out-of-order replies and rejects protocol/page errors', async () => {
  const socket = new Socket(); const client = new Cdp(socket);
  const a = client.call('A'); const b = client.call('B');
  socket.reply(2, { result: { value: 'b' } }); socket.reply(1, { result: { value: 'a' } });
  assert.deepEqual(await a, { value: 'a' }); assert.deepEqual(await b, { value: 'b' });
  const error = assert.rejects(client.call('C'), /unsupported/); socket.reply(3, { error: { message: 'unsupported' } }); await error;
  const pageError = assert.rejects(client.evaluate(() => {}), /script failed/);
  socket.reply(4, { result: { exceptionDetails: { text: 'script failed' } } }); await pageError;
  client.close();
});
test('CDP bounds waits and rejects pending work on disconnect', async () => {
  const socket = new Socket(); const client = new Cdp(socket, 5);
  await assert.rejects(client.call('neverReplies'), /timeout/);
  const closed = assert.rejects(client.call('pending'), /socket close/); socket.close(); await closed;
  assert.equal(client.pending.size, 0);
});
test('readiness failure is a test failure, never a silent skip', async () => {
  await assert.rejects(waitFor('native feature', async () => false, { timeout: 5, interval: 1 }), /native feature/);
});

test('R8 keyboard geometry method keeps its public bridge name', () => {
  const map = 'com.proteus.opendraft.KeyboardVisibility -> com.proteus.opendraft.KeyboardVisibility:\n    java.lang.String snapshot() -> snapshot\n';
  assert(bridgeKept(map, 'KeyboardVisibility'));
  assert(!bridgeKept(map.replace('-> snapshot', '-> a'), 'KeyboardVisibility'));
});
