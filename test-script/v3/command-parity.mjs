/**
 * Every command 2.x offers must still be in 3.0.
 *
 *   node test-script/v3/command-parity.mjs <2.x build> <3.0 build>
 *
 * Opens both builds on a computer, a tablet and a phone, in every kind of
 * script that has commands of its own, and compares what Find a command lists:
 * it reads the live menus, so a command missing there is missing everywhere.
 * Exits 1 and names what is gone.
 */
import path from 'path';
import { openEditor, playwright, serve } from './harness.mjs';

const FORMATS = ['', '__av_script__', '__stage_play__', '__musical__', '__interactive__', '__vertical_series__', '__comic__', '__manuscript__'];
const SCREENS = {
  computer: { viewport: { width: 1480, height: 960 } },
  tablet: { viewport: { width: 1180, height: 820 }, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};
/** 2.x command -> what 3.0 calls it. Each is a decision; say why. */
const RENAMED = {};
/** Listed twice in 2.x (File and Tools); once in 3.0. */
const ONCE = new Set(['Manage Projects…']);

const PALETTE = process.platform === 'darwin' ? 'Meta+k' : 'Control+k';
const runCommand = async (page, name) => {
  await page.keyboard.press(PALETTE);
  await page.locator('.command-palette-input').fill(name);
  await page.keyboard.press('Enter');
};
const newScriptIn = async (page) => {
  await runCommand(page, 'New Script');
  await page.waitForTimeout(700);
};
/** The writer writes in this format alone, so New Script starts in it without asking. */
const writingIn = (format) => ({
  'opendraft:enabledScriptFormats': JSON.stringify([format]), 'opendraft:defaultScriptFormat': format, 'opendraft:formatPreferencesInitialized': '1',
});
/** What a new film screenplay starts with. Any other format starts differently, so this shows it took. */
const SCREENPLAY_START = 'INT./EXT. LOCATION - TIME';
const startsAsScreenplay = (page) => page.evaluate((text) => {
  const first = document.querySelector('.ProseMirror > *');
  return !first || (first.getAttribute('data-placeholder') ?? '') === text || document.querySelectorAll('.ProseMirror > *').length < 2;
}, SCREENPLAY_START);
const commands = async (page) => {
  await page.keyboard.press(PALETTE);
  await page.locator('.command-palette-list').waitFor();
  const rows = await page.locator('.command-palette-item').evaluateAll((els) => els.map((el) => ({
    label: el.querySelector('.command-palette-label').textContent.replace(/^✓ /, ''),
    path: el.querySelector('.command-palette-path').textContent,
  })));
  await page.keyboard.press('Escape');
  return rows;
};
const count = (rows) => rows.reduce((m, r) => m.set(r.label, (m.get(r.label) ?? 0) + 1), new Map());

const [oldDir, newDir] = process.argv.slice(2).map((d) => path.resolve(d));
if (!oldDir || !newDir) { console.error('Usage: command-parity.mjs <2.x build> <3.0 build>'); process.exit(2); }
const servers = await Promise.all([serve(oldDir), serve(newDir)]);
const browser = await playwright().chromium.launch();
let gone = 0;
try {
  const jobs = Object.entries(SCREENS).flatMap(([screen, context]) => FORMATS.map((format) => ({ screen, context, format })));
  const run = async ({ screen, context, format }) => {
    const [before, after] = await Promise.all(servers.map(async (server) => {
      const app = await openEditor(browser, server.base, { ...context, storage: format ? writingIn(format) : {} });
      try {
        // A new script starts in the format the writer prefers.
        if (format) {
          await newScriptIn(app.page);
          if (await startsAsScreenplay(app.page)) throw new Error(`${format} did not open: a screenplay did, so there is nothing to compare`);
        }
        return await commands(app.page); } finally { await app.close(); }
    }));
    const now = count(after);
    const missing = [...count(before)].filter(([label, n]) => (now.get(RENAMED[label] ?? label) ?? 0) < (ONCE.has(label) ? 1 : n));
    gone += missing.length;
    console.log(`${screen}, ${format || 'screenplay'}: ${before.length} commands in 2.x, ${after.length} in 3.0${missing.length ? `, MISSING: ${missing.map(([l]) => l).join('; ')}` : ''}`);
    return { before, after };
  };
  while (jobs.length) await Promise.all(jobs.splice(0, 4).map(run));
} finally {
  await browser.close();
  servers.forEach((s) => s.close());
}
process.exit(gone ? 1 : 0);
