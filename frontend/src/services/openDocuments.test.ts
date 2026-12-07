import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => [{ label: 'main', title: 'Script' }, { label: 'main-2', title: 'Other' }, { label: 'panel-main-navigator-1', title: 'Navigator' }]) }));
import { claimOpenDocument, findWindowWithDocument, markDocumentShowing, scriptOpenAnywhere } from './openDocuments';
const key = 'opendraft:open-documents';
function windowLabel(label: string) { vi.stubGlobal('window', { __TAURI_INTERNALS__: { metadata: { currentWindow: { label } } } }); }
beforeEach(() => localStorage.removeItem(key));
afterEach(() => { vi.unstubAllGlobals(); localStorage.removeItem(key); });
it('never lets a panel claim a second copy of its owner document', () => {
  windowLabel('main'); claimOpenDocument('script:p/s', 'Script'); const before = localStorage.getItem(key);
  windowLabel('panel-main-navigator-1'); claimOpenDocument('script:p/s', 'Navigator');
  expect(localStorage.getItem(key)).toBe(before);
});
it('drops a stale panel claim without weakening the guard for real editor windows', async () => {
  windowLabel('main-2');
  localStorage.setItem(key, JSON.stringify([{ window: 'panel-main-navigator-1', key: 'script:p/s', title: 'Navigator', at: 1 }]));
  expect(await findWindowWithDocument('script:p/s')).toBeNull();
  localStorage.setItem(key, JSON.stringify([{ window: 'main', key: 'script:p/s', title: 'Script', at: 1 }]));
  expect(await findWindowWithDocument('script:p/s')).toEqual({ window: 'main', title: 'Script' });
});
it('counts a script as open here only while an editor shows it', async () => {
  windowLabel('main');
  expect(await scriptOpenAnywhere('p', 's')).toBe(false);
  const first = markDocumentShowing('p', 's');
  const second = markDocumentShowing('p', 's'); // the next editor mounts before the last unmounts
  expect(await scriptOpenAnywhere('p', 's')).toBe(true);
  first();
  first(); // releasing twice does not drop the other editor's mark
  expect(await scriptOpenAnywhere('p', 's')).toBe(true);
  second();
  expect(await scriptOpenAnywhere('p', 's')).toBe(false);
  expect(markDocumentShowing(null, null)).toBeTypeOf('function');
});
it('still counts a script open in another live window', async () => {
  windowLabel('main-2');
  localStorage.setItem(key, JSON.stringify([{ window: 'main', key: 'script:p/s', title: 'Script', at: 1 }]));
  expect(await scriptOpenAnywhere('p', 's')).toBe(true);
});

/** Web Locks as a browser keeps them, shared by every tab of the origin:
 *  `tab` is whose request the next calls make. */
function fakeLocks() {
  const held: Array<{ name: string; mode: string; tab: string }> = [];
  let tab = 'this';
  const locks = {
    request: vi.fn((name: string, options: { mode: string }, callback: () => Promise<void>) => {
      const lock = { name, mode: options.mode, tab };
      held.push(lock);
      return callback().finally(() => held.splice(held.indexOf(lock), 1));
    }),
    query: vi.fn(async () => ({ held: held.map(({ name, mode }) => ({ name, mode })) })),
  };
  return { locks, held, as(next: string) { tab = next; } };
}
function browserTab(locks: object) { vi.stubGlobal('navigator', { locks }); vi.stubGlobal('window', {}); }
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it('counts a script open in another tab of the web app, and not once that tab lets it go', async () => {
  const browser = fakeLocks();
  browserTab(browser.locks);
  browser.as('other');
  const otherTab = markDocumentShowing('p', 's');
  browser.as('this');
  expect(await scriptOpenAnywhere('p', 's')).toBe(true);
  expect(await scriptOpenAnywhere('p', 'other-script')).toBe(false);
  otherTab();
  await settle();
  expect(browser.held).toEqual([]);
  expect(await scriptOpenAnywhere('p', 's')).toBe(false);
});

it('holds one lock per script however many editors in the tab show it', async () => {
  const browser = fakeLocks();
  browserTab(browser.locks);
  const first = markDocumentShowing('p', 's');
  const second = markDocumentShowing('p', 's');
  expect(browser.locks.request).toHaveBeenCalledTimes(1);
  expect(browser.held).toEqual([{ name: 'opendraft:showing:script:p/s', mode: 'shared', tab: 'this' }]);
  first();
  await settle();
  expect(browser.held).toHaveLength(1);
  second();
  await settle();
  expect(browser.held).toEqual([]);
});

it('treats a script as open when the browser cannot say which locks are held', async () => {
  const browser = fakeLocks();
  browser.locks.query.mockRejectedValueOnce(new Error('denied'));
  browserTab(browser.locks);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await scriptOpenAnywhere('p', 's')).toBe(true);
  warn.mockRestore();
});

it('sees only its own tab in a browser without Web Locks, as before', async () => {
  browserTab(undefined as unknown as object);
  vi.stubGlobal('navigator', {});
  expect(await scriptOpenAnywhere('p', 's')).toBe(false);
  const release = markDocumentShowing('p', 's');
  expect(await scriptOpenAnywhere('p', 's')).toBe(true);
  release();
});
