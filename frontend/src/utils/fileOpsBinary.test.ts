/**
 * Reading file bytes through the `read_binary_file` command.
 *
 * The command used to return `Vec<u8>`, which Tauri serialises as a JSON array
 * with one number per byte — tens of millions of numbers for an audio file or
 * a scanned PDF. It now returns a raw IPC response, which arrives as an
 * ArrayBuffer. The reader takes both, so an older desktop build still works.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** read_content_uri_bytes's raw reply: u16 name length, the name, the bytes (lib.rs). */
const framed = vi.hoisted(() => (name: string, bytes: number[]) => {
  const encoded = new TextEncoder().encode(name);
  const out = new Uint8Array(2 + encoded.length + bytes.length);
  new DataView(out.buffer).setUint16(0, encoded.length);
  out.set(encoded, 2);
  out.set(bytes, 2 + encoded.length);
  return out.buffer;
});

const fake = vi.hoisted(() => ({
  os: 'macos',
  reply: null as unknown,
  commands: [] as string[],
  dialogPath: '/scripts/notes.wav' as string | null,
}));

vi.mock('../services/platform', () => ({
  isTauri: () => true,
  getOS: () => fake.os,
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: async () => fake.dialogPath,
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string) => {
    fake.commands.push(command);
    if (command === 'read_binary_file') return fake.reply;
    if (command === 'android_pick_file') return;
    if (command === 'android_get_picked_file') return 'content://picked/1';
    if (command === 'read_content_uri_bytes') return framed('scan.pdf', [7, 8]);
    throw new Error(`Unexpected command: ${command}`);
  },
}));

import { binaryCommandBytes, contentUriReply, openBinaryFile, openFileBytes, PICKER_CANCEL_GRACE_MS, readBinaryPath } from './fileOps';

const bytesOf = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)];

beforeEach(() => {
  fake.os = 'macos';
  fake.reply = null;
  fake.commands = [];
  fake.dialogPath = '/scripts/notes.wav';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('binaryCommandBytes', () => {
  it('passes a raw ArrayBuffer through untouched', () => {
    const buffer = new Uint8Array([1, 2, 3]).buffer;
    expect(binaryCommandBytes(buffer)).toBe(buffer);
  });

  it('accepts the JSON number array older builds return', () => {
    expect(bytesOf(binaryCommandBytes([1, 2, 255]))).toEqual([1, 2, 255]);
  });

  it('copies only the viewed part of a typed array', () => {
    const whole = new Uint8Array([9, 1, 2, 9]);
    expect(bytesOf(binaryCommandBytes(whole.subarray(1, 3)))).toEqual([1, 2]);
  });

  it('refuses anything that is not bytes, rather than returning an empty file', () => {
    expect(() => binaryCommandBytes(null)).toThrow('read_binary_file returned null');
    expect(() => binaryCommandBytes('abc')).toThrow('returned string');
  });
});

describe('reading a picked file on desktop', () => {
  it('reads the bytes the raw response carries', async () => {
    fake.reply = new Uint8Array([4, 5, 6]).buffer;
    expect(bytesOf(await readBinaryPath('/x.bin'))).toEqual([4, 5, 6]);
  });

  it('openBinaryFile returns the name and bytes', async () => {
    fake.reply = new Uint8Array([1]).buffer;
    const opened = await openBinaryFile([{ name: 'Audio', extensions: ['wav'] }]);
    expect(opened?.name).toBe('notes.wav');
    expect(bytesOf(opened!.content)).toEqual([1]);
  });

  it('openBinaryFile resolves to null when the dialog is cancelled', async () => {
    fake.dialogPath = null;
    await expect(openBinaryFile()).resolves.toBeNull();
    expect(fake.commands).not.toContain('read_binary_file');
  });
});

describe('openFileBytes', () => {
  it('uses the desktop dialog on desktop', async () => {
    fake.reply = new Uint8Array([3]).buffer;
    const opened = await openFileBytes();
    expect(opened?.name).toBe('notes.wav');
    expect(fake.commands).toEqual(['read_binary_file']);
  });

  it('uses the native document picker on Android, as File → Import does', async () => {
    fake.os = 'android';
    // The picker waits for the app to come back to the foreground.
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    const opened = await openFileBytes([{ name: 'PDF', extensions: ['pdf'] }]);
    expect(opened?.name).toBe('scan.pdf');
    expect(bytesOf(opened!.content)).toEqual([7, 8]);
    expect(fake.commands).toContain('read_content_uri_bytes');
    expect(fake.commands).not.toContain('read_binary_file');
  });
});

describe('contentUriReply', () => {
  it('reads the display name and the bytes out of the raw reply', () => {
    const reply = contentUriReply(framed('Scène 1.fadein', [0, 255, 10]));
    expect(reply.name).toBe('Scène 1.fadein');
    expect(bytesOf(reply.bytes)).toEqual([0, 255, 10]);
  });

  it('reads the same reply delivered as a typed array or a number array', () => {
    const raw = new Uint8Array(framed('a.pdf', [5]));
    expect(contentUriReply(raw).name).toBe('a.pdf');
    expect(bytesOf(contentUriReply([...raw]).bytes)).toEqual([5]);
  });

  it('still accepts the older { bytes, filename } reply', () => {
    const reply = contentUriReply({ bytes: [1, 2], filename: 'old.fdx' });
    expect(reply.name).toBe('old.fdx');
    expect(bytesOf(reply.bytes)).toEqual([1, 2]);
  });

  it('refuses a reply too short for the name it announces', () => {
    expect(() => contentUriReply(new Uint8Array([0]).buffer)).toThrow('too short');
    expect(() => contentUriReply(new Uint8Array([0, 9, 65]).buffer)).toThrow('longer than its reply');
  });
});

describe('the file input picker (web and iOS)', () => {
  /** A stand-in for <input type=file>, the window and FileReader in the node test environment. */
  function stubBrowser({ cancelEvent, readFails = false }: { cancelEvent: boolean; readFails?: boolean }) {
    const input = Object.assign(new EventTarget(), {
      type: '', accept: '', files: null as { name: string }[] | null,
      onchange: null as null | (() => void),
      click: () => undefined,
    });
    if (cancelEvent) Object.assign(input, { oncancel: null });
    const page = new EventTarget();
    vi.stubGlobal('document', { createElement: () => input });
    vi.stubGlobal('window', page);
    vi.stubGlobal('FileReader', class {
      result: ArrayBuffer | null = null;
      error: Error | null = null;
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      readAsArrayBuffer() {
        queueMicrotask(() => {
          if (readFails) { this.error = new Error('NotReadableError'); this.onerror?.(); }
          else { this.result = new Uint8Array([42]).buffer; this.onload?.(); }
        });
      }
    });
    return {
      input, page,
      choose: (name: string) => { input.files = [{ name }]; input.onchange?.(); },
    };
  }

  beforeEach(() => { fake.os = 'ios'; });
  afterEach(() => { vi.useRealTimers(); });

  it('returns the chosen file', async () => {
    const browser = stubBrowser({ cancelEvent: true });
    const opened = openFileBytes();
    browser.choose('memo.m4a');
    const result = await opened;
    expect(result?.name).toBe('memo.m4a');
    expect(bytesOf(result!.content)).toEqual([42]);
  });

  it('resolves to null when the writer cancels, rather than waiting forever', async () => {
    const browser = stubBrowser({ cancelEvent: true });
    const opened = openFileBytes();
    browser.input.dispatchEvent(new Event('cancel'));
    await expect(opened).resolves.toBeNull();
  });

  it('treats focus coming back with no file as a cancel where there is no cancel event', async () => {
    vi.useFakeTimers();
    const browser = stubBrowser({ cancelEvent: false });
    const opened = openFileBytes();
    browser.page.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(PICKER_CANCEL_GRACE_MS);
    await expect(opened).resolves.toBeNull();
  });

  it('does not report a cancel when the file arrives just after focus', async () => {
    vi.useFakeTimers();
    const browser = stubBrowser({ cancelEvent: false });
    const opened = openFileBytes();
    browser.page.dispatchEvent(new Event('focus'));
    browser.choose('late.wav');
    await vi.advanceTimersByTimeAsync(PICKER_CANCEL_GRACE_MS);
    await expect(opened).resolves.toMatchObject({ name: 'late.wav' });
  });

  it('rejects with the reason when the chosen file cannot be read', async () => {
    const browser = stubBrowser({ cancelEvent: true, readFails: true });
    const opened = openFileBytes();
    browser.choose('broken.wav');
    await expect(opened).rejects.toThrow('NotReadableError');
  });
});
