import { setTimeout as delay } from 'node:timers/promises';

export function tableReadServiceReady(manifest) {
  const service = manifest.match(/<service\b[^>]*android:name=["'](?:com\.proteus\.opendraft\.|\.)TableReadService["'][^>]*>/s)?.[0] ?? '';
  const attribute = name => new RegExp(`android:${name}=["']([^"']+)["']`).exec(service)?.[1];
  const type = attribute('foregroundServiceType') ?? '';
  const mask = /^(?:0x[\da-f]+|\d+)$/i.test(type) ? Number(type) : type.split('|').includes('mediaPlayback') ? 2 : 0;
  return attribute('exported') === 'false' && Number.isSafeInteger(mask) && (mask & 2) === 2
    && ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'WAKE_LOCK']
      .every(name => manifest.includes(`android:name="android.permission.${name}"`));
}

export function activeWakeLocks(dump) {
  const start = /^\s*Wake Locks:\s*size=\d+[^\n]*\n/m.exec(dump);
  assertFormat(start, 'No active wake-lock section');
  const rest = dump.slice(start.index + start[0].length);
  const end = /^\s*Suspend Blockers:/m.exec(rest);
  assertFormat(end, 'No end to active wake-lock section');
  return rest.slice(0, end.index);
}
function assertFormat(value, message) { if (!value) throw new Error(message); }

export function tableReadMediaState(dump) {
  const section = dump.slice(dump.indexOf('OpenDraft Table Read'));
  // Android 15 includes the enum name, e.g. PLAYING(3); older releases use 3.
  const state = /state\s*=\s*PlaybackState\s*\{\s*state\s*=\s*(?:[A-Z_]+\()?([0-9]+)\)?/.exec(section);
  const line = /description=Table Read,\s*(\d+)\s*\/\s*(\d+)/.exec(section);
  return { state: state ? Number(state[1]) : null, line: line ? Number(line[1]) : null, total: line ? Number(line[2]) : null };
}

export function supportedStates(text) {
  const found = [...text.matchAll(/identifier\s*=\s*(\d+)[^}]*?name\s*=\s*['"]([^'"]+)['"]/gi)]
    .map(m => ({ id: Number(m[1]), name: m[2] }));
  if (!found.length) {
    found.push(...[...text.matchAll(/^\s*(\d+)\s*:\s*([A-Z_]+)\s*$/gm)].map(m => ({ id: Number(m[1]), name: m[2] })));
  }
  const roles = {};
  for (const state of found) {
    const role = /(?:^|_)HALF_OPEN(?:ED)?$/.test(state.name) ? 'half'
      : /(?:^|_)(?:CLOSED|FOLDED)$/.test(state.name) ? 'closed'
        : /(?:^|_)(?:OPENED|OPEN|UNFOLDED)$/.test(state.name) ? 'open' : null;
    if (!role) continue;
    if (roles[role] && roles[role].id !== state.id) throw new Error(`Ambiguous ${role} device states`);
    roles[role] = state;
  }
  if (Object.keys(roles).length !== 3 || new Set(Object.values(roles).map(s => s.id)).size !== 3) {
    throw new Error('Emulator must report distinct CLOSED, HALF_OPENED and OPENED states');
  }
  return roles;
}

export function bridgeKept(mapping, name = 'FoldPostureBridge') {
  const section = mapping.match(new RegExp(`^com\\.proteus\\.opendraft\\.${name} -> com\\.proteus\\.opendraft\\.${name}:\\r?\\n((?:[ \\t].*\\r?\\n|#.*\\r?\\n)*)`, 'm'))?.[1] ?? '';
  return /^\s*(?:\d+:\d+:)?java\.lang\.String snapshot\(\)(?::\d+(?::\d+)?)? -> snapshot\s*$/m.test(section);
}

export function imeShown(text) {
  const match = text.match(/\bmInputShown\s*[=:]\s*(true|false)\b/)
    ?? text.match(/\bisInputViewShown\s*[=:]\s*(true|false)\b/);
  if (!match) throw new Error('Unrecognized input_method dump: cannot establish keyboard visibility');
  return match[1] === 'true';
}

/** The apps Android is showing an "isn't responding" or "keeps stopping" dialog for. */
export function errorDialogPackages(text) {
  return [...new Set([...text.matchAll(/^\s*Window #\d+ Window\{.*? Application (?:Not Responding|Error): ([\w.]+)/gm)].map(m => m[1]))];
}

/**
 * Close such dialogs of other apps, and say whose they were. On a slow runner
 * the emulator's launcher can hang while it starts; its dialog then lies over
 * the app and takes every tap and key. Stopping that app closes its dialog.
 * One for the app under test is a real failure, so it is reported, not closed.
 */
export function closeOtherAppDialogs({ shell, pkg, closed = [] }) {
  const found = errorDialogPackages(shell('dumpsys', 'window', '-a', 'windows'));
  if (found.includes(pkg)) throw new Error(`Android reports that ${pkg} stopped or is not responding`);
  for (const other of found) {
    shell('am', 'force-stop', other);
    closed.push(other);
    console.log(`closed Android's error dialog for ${other}`);
  }
  return found;
}

/**
 * Tap a field and wait for the keyboard. The tap is repeated only after a
 * dialog that may have taken it was closed: a field that ignores a tap it did
 * get has to fail.
 */
export async function showKeyboard({ shell, pkg, tap, closed }, options) {
  let tapped = false;
  await waitFor('actual Android soft keyboard', async () => {
    if (imeShown(shell('dumpsys', 'input_method'))) return true;
    if (closeOtherAppDialogs({ shell, pkg, closed }).length) tapped = false;
    else if (!tapped) { await tap(); tapped = true; }
    return false;
  }, options);
}

/** A missing/stale feature is not proof that the device opened flat. */
export function flatFeature(snapshot) {
  const native = snapshot?.native;
  return native?.status === 'available' && native.active === true
    && native.confirmed === true && native.feature?.folded === false;
}

/** WindowManager's full window dump uses display pixels, like adb input. */
export function windowInputFrame(text, component) {
  const sections = text.split(/(?=^\s*Window #\d+ Window\{)/m);
  const matches = sections.filter(section => {
    const header = section.trimStart().split('\n')[0];
    return header.startsWith('Window #') && header.includes(component)
      && /\bmHasSurface=true\b/.test(section) && !/\bisVisible=false\b/.test(section);
  });
  if (matches.length !== 1) throw new Error(`Expected one visible ${component} window, got ${matches.length}`);
  const section = matches[0];
  const display = section.match(/\bmDisplayId=(\d+)\b/);
  const bounds = section.match(/\bframe=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/)
    ?? section.match(/\bmFrame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/)
    ?? section.match(/\bmFrame=Rect\((-?\d+),\s*(-?\d+) - (-?\d+),\s*(-?\d+)\)/);
  if (!display || !bounds) throw new Error('Window dump has no display/frame; request dumpsys window -a windows');
  const [left, top, right, bottom] = bounds.slice(1).map(Number);
  if (right <= left || bottom <= top) throw new Error('Window frame is empty');
  return { displayId: Number(display[1]), left, top, width: right - left, height: bottom - top };
}

export function displayInputPoint(point, frame) {
  if (![point?.x, point?.y, frame.left, frame.top, frame.width, frame.height].every(Number.isFinite)
    || point.x < 0 || point.y < 0 || point.x >= frame.width || point.y >= frame.height) {
    throw new Error('Writing-field point lies outside the current window');
  }
  return { x: Math.round(frame.left + point.x), y: Math.round(frame.top + point.y), displayId: frame.displayId };
}

export function rotationLock(text) {
  const value = text.trim();
  if (value === 'free') return ['free'];
  const match = value.match(/^lock ([0-3])$/);
  if (!match) throw new Error(`Unrecognized WindowManager rotation lock: ${value}`);
  return ['lock', match[1]];
}

export function physicalDisplays(text) {
  const ids = [...new Set([...text.matchAll(/\bDisplay\s+(\d+)\s+\(/g)].map(m => m[1]))];
  if (!ids.length) throw new Error('No physical SurfaceFlinger display IDs');
  return ids; // Keep 64-bit IDs as strings, not imprecise JavaScript numbers.
}

export function pngImage(bytes) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const offset = bytes.indexOf(signature);
  if (offset < 0) throw new Error('Screenshot is not PNG data');
  const data = bytes.subarray(offset);
  if (data.length < 33 || data.toString('ascii', 12, 16) !== 'IHDR' || data.toString('ascii', data.length - 8, data.length - 4) !== 'IEND') {
    throw new Error('Screenshot PNG is incomplete');
  }
  const width = data.readUInt32BE(16); const height = data.readUInt32BE(20);
  if (!width || !height) throw new Error('Screenshot PNG has no dimensions');
  return { data, width, height };
}

export async function waitFor(label, read, { timeout = 60_000, interval = 250 } = {}) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try { const value = await read(); if (value) return value; } catch (error) { last = error; }
    await delay(interval);
  }
  throw new Error(`${label} did not become ready${last ? `: ${last.message}` : ''}`);
}

/** One bounded CDP page connection. No application-side test endpoint. */
export class Cdp {
  constructor(socket, timeout = 15_000) {
    this.socket = socket;
    this.timeout = timeout;
    this.nextId = 0;
    this.pending = new Map();
    socket.addEventListener('message', event => {
      let reply;
      try { reply = JSON.parse(String(event.data)); } catch { return; }
      const task = this.pending.get(reply.id);
      if (!task) return;
      this.pending.delete(reply.id); clearTimeout(task.timer);
      if (reply.error) task.reject(new Error(reply.error.message));
      else task.resolve(reply.result);
    });
    for (const event of ['close', 'error']) socket.addEventListener(event, () => this.abort(new Error(`CDP socket ${event}`)));
  }
  static async connect(url) {
    const socket = new WebSocket(url);
    const client = new Cdp(socket);
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { socket.close(); reject(new Error('CDP connection timeout')); }, 15_000);
        socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
        socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP connection failed')); }, { once: true });
      });
      return client;
    } catch (error) { client.close(); throw error; }
  }
  call(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP ${method} timeout`)); }, this.timeout);
      this.pending.set(id, { resolve, reject, timer });
      try { this.socket.send(JSON.stringify({ id, method, params })); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  async evaluate(fn, ...args) {
    const result = await this.call('Runtime.evaluate', {
      expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    if (result.result?.subtype === 'error') throw new Error(result.result.description);
    return result.result?.value;
  }
  abort(error) {
    for (const task of this.pending.values()) { clearTimeout(task.timer); task.reject(error); }
    this.pending.clear();
  }
  close() { this.abort(new Error('CDP connection closed')); this.socket.close(); }
}
