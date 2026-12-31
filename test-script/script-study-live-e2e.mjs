/**
 * The word lock in a live session, for two people: only the host sets it, it
 * holds for both, and the guest is told when it changes.
 *
 *   cd collab-server && INVITE_CODE_SESSIONS=1 PORT=4010 npx ts-node src/server.ts
 *   cd frontend && npx vite --port 5199
 *   OPENDRAFT_TEST_URL=http://127.0.0.1:5199 COLLAB_URL=ws://127.0.0.1:4010 node test-script/script-study-live-e2e.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.OPENDRAFT_TEST_URL ?? 'http://127.0.0.1:5199';
const COLLAB = process.env.COLLAB_URL ?? 'ws://127.0.0.1:4010';
const SHOTS = process.env.SHOTS;

const browser = await chromium.launch();
const step = (text) => console.log(`ok - ${text}`);
const pages = [];
async function open() {
  const context = await browser.newContext({ viewport: { width: 1300, height: 850 } });
  await context.addInitScript((url) => localStorage.setItem('opendraft:collabServerUrl', url), COLLAB);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(BASE);
  await page.getByText('Blank Document').click();
  await page.locator('.ProseMirror').waitFor();
  pages.push(page);
  return page;
}
const collaboration = async (page, item) => {
  await page.getByText('Tools', { exact: true }).first().click();
  await page.getByText('Collaboration', { exact: true }).last().hover();
  await page.getByText(item).last().click();
};
const words = (page) => page.evaluate(() => document.querySelector('.ProseMirror').editor.state.doc.textContent);
const type = async (page, text) => {
  await page.evaluate(() => document.querySelector('.ProseMirror').editor.commands.focus('end'));
  await page.keyboard.type(text);
};
const pill = (page) => page.getByRole('button', { name: 'Words locked' });

try {
  const host = await open();
  await host.evaluate(() => {
    const n = (type, t) => ({ type, content: [{ type: 'text', text: t }] });
    document.querySelector('.ProseMirror').editor.commands.setContent(
      { type: 'doc', content: [n('sceneHeading', 'INT. LIGHTHOUSE - NIGHT'), n('action', 'Rain.')] }, { emitUpdate: true });
  });
  // Only a saved script can be shared; saving needs an account, so this one is only said to be.
  await host.evaluate(async () => {
    const { useProjectStore } = await import('/src/stores/projectStore.ts');
    useProjectStore.setState({ currentProject: { id: 'word-lock', name: 'Word lock' }, currentScriptId: 'word-lock' });
  });
  await collaboration(host, 'Collaborate...');
  await host.getByRole('button', { name: /invite code/ }).click();
  await host.locator('#cowrite-host-name').fill('Ana');
  await host.locator('#cowrite-guest-name').fill('Ben');
  await host.getByRole('button', { name: 'Create Code' }).click();
  const code = (await host.locator('.cowrite-code').innerText()).trim();
  await host.getByRole('button', { name: 'Close' }).last().click();

  const guest = await open();
  await collaboration(guest, 'Join Collaboration…');
  await guest.locator('#join-collab-link').fill(code);
  await guest.locator('#join-collab-name').fill('Ben');
  await guest.getByRole('button', { name: 'Join Session' }).click();
  await guest.waitForFunction(() => document.querySelector('.ProseMirror')?.textContent.includes('Rain.'));
  await type(guest, ' Ben was here.');
  await host.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('Ben was here.'));
  step('two people write in one script');

  const lockIn = async (page) => {
    await page.getByText('Tools', { exact: true }).first().click();
    await page.getByText('Study & Practice', { exact: true }).last().hover();
    await page.getByText('Script Study…').last().click();
    return page.locator('.study-dialog').getByLabel('Lock the script’s words');
  };
  await (await lockIn(host)).check();
  await host.locator('.study-dialog').getByRole('button', { name: 'Close' }).click();
  await guest.getByText('Ana locked the words.').first().waitFor();
  if (SHOTS) await guest.screenshot({ path: `${SHOTS}/live-session.png` });
  step('the guest is told who locked the words');

  const before = await words(host);
  await type(guest, 'zzz');
  await guest.keyboard.press('ControlOrMeta+z');
  await guest.getByText('The host has locked the words.').first().waitFor();
  assert.ok(await pill(guest).isDisabled());
  assert.ok(await (await lockIn(guest)).isDisabled());
  await guest.locator('.study-dialog').getByRole('button', { name: 'Close' }).click();
  await type(host, 'zzz');
  await host.keyboard.press('ControlOrMeta+z');
  await host.waitForTimeout(500);
  assert.equal(await words(guest), before);
  assert.equal(await words(host), before);
  step('neither can change them or undo what was written before, and the guest can’t unlock them');

  await pill(host).click();
  await guest.getByText('The host unlocked the words.').first().waitFor();
  await type(guest, ' Again.');
  await host.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('Again.'));
  step('the host unlocks them, and writing goes on');
} catch (err) {
  await Promise.all(pages.map((page, i) => page.screenshot({ path: `/tmp/script-study-live-${i}.png` })));
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
