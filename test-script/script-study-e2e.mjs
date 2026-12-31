/**
 * Script Study, driven through the real web UI: what the unit tests cannot
 * see, as they run without a page.
 *
 *   cd frontend && npx vite --port 5199
 *   OPENDRAFT_TEST_URL=http://127.0.0.1:5199 node test-script/script-study-e2e.mjs
 *
 * Needs Node's `playwright` with a Chromium. Set SHOTS to a folder to keep
 * screenshots and the exported files.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.OPENDRAFT_TEST_URL ?? 'http://127.0.0.1:5173';
const SHOTS = process.env.SHOTS;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
page.setDefaultTimeout(10000);
page.on('pageerror', (e) => { console.error('page error', e); process.exitCode = 1; });
const dialog = page.locator('.study-dialog');
const lock = dialog.getByLabel('Lock the script’s words');
const pill = page.getByText('Words locked', { exact: true });
const doc = () => page.evaluate(() => document.querySelector('.ProseMirror').editor.getJSON().content);
const text = async () => JSON.stringify((await doc()).map((n) => [n.type, n.content?.map((c) => c.text)]));
const heading = async (i) => (await doc()).filter((n) => n.type === 'sceneHeading')[i].attrs;
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const step = (name) => console.log(`ok - ${name}`);

async function open() {
  await page.getByText('Tools', { exact: true }).first().click();
  await page.getByText('Study & Practice', { exact: true }).last().hover();
  await page.getByText('Script Study…').last().click();
  await dialog.waitFor();
}
const close = () => dialog.getByRole('button', { name: 'Close' }).click();

try {
  await page.goto(BASE);
  await page.getByText('Blank Document').click();
  await page.locator('.ProseMirror').waitFor();
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const n = (type, t) => ({ type, content: [{ type: 'text', text: t }] });
    document.querySelector('.ProseMirror').editor.commands.setContent({ type: 'doc', content: [
      n('sceneHeading', 'INT. LIGHTHOUSE - NIGHT'),
      n('action', 'Rain on the glass. MARA, 60, winds the lamp by hand. It turns twice and stops.'),
      n('character', 'MARA'), n('dialogue', 'Forty years. You pick tonight.'),
      n('sceneHeading', 'EXT. HARBOUR - NIGHT'),
      n('action', 'TOM, 30, loads a small boat. He looks up. The lighthouse is dark.'),
      n('character', 'TOM'), n('dialogue', 'She never lets it go out.'),
      n('sceneHeading', 'INT. LIGHTHOUSE - STAIRS - LATER'),
      n('action', 'Tom climbs with a toolbox. Mara bars the way.'),
      n('character', 'MARA'), n('dialogue', 'I said I don’t need you.'),
      n('character', 'TOM'), n('dialogue', 'There’s a ship out there, Mum.'),
      n('action', 'She steps aside.'),
    ] }, { emitUpdate: true });
    document.querySelector('.ProseMirror').editor.commands.setTextSelection(3);
  });
  await page.waitForTimeout(500);

  await open();
  assert.equal(await dialog.locator('.study-scene').count(), 3);
  const untouched = await heading(0);
  await dialog.getByLabel('What happens').focus();
  await dialog.getByLabel('Theme', { exact: true }).focus();
  assert.deepEqual(await heading(0), untouched);
  step('going into a field changes nothing in the script');
  await dialog.getByLabel('What happens').fill('Mara’s lamp fails and she tries to fix it alone.');
  await dialog.getByLabel('Sequence', { exact: true }).fill('The lamp goes out');
  await dialog.getByLabel('Plot point').fill('Opening');
  await dialog.getByLabel('Theme', { exact: true }).fill('Pride keeps her in the dark.');
  await dialog.locator('.study-change input, .study-change textarea').first().fill('Won’t ask for help');
  await dialog.getByRole('button', { name: 'Next scene' }).click();
  const first = await heading(0);
  assert.equal(first.synopsis, 'Mara’s lamp fails and she tries to fix it alone.');
  assert.equal(first.sequenceName, 'The lamp goes out');
  assert.equal(first.sceneDetails.plotPoint, 'Opening');
  assert.equal(first.sceneDetails.theme, 'Pride keeps her in the dark.');
  assert.deepEqual(Object.values(first.sceneDetails.arcs), ['Won’t ask for help']);
  step('what is written about a scene is kept on it');

  await dialog.getByRole('button', { name: 'Same as the scene before' }).click();
  assert.equal((await heading(1)).sequenceId, first.sequenceId);
  await dialog.getByRole('button', { name: /plotline/i }).click();
  await dialog.locator('.study-fields .study-check input').first().check();
  assert.equal((await heading(1)).plotlines.length, 1);
  await dialog.getByLabel('What happens').fill('Tom sees the light is out and turns back.');
  step('a scene joins the sequence before it, and a new plotline');

  await lock.check();
  await dialog.locator('.study-scene').nth(2).click();
  await dialog.getByLabel('Plot point').fill('No way back');
  await dialog.getByLabel('What happens').fill('Mara has to let Tom in, because a ship is coming.');
  await dialog.locator('.study-change input, .study-change textarea').first().fill('Steps aside');
  await dialog.getByLabel('Theme', { exact: true }).fill('Taking help is not giving up.');
  await dialog.getByLabel('Theme', { exact: true }).press('Tab');
  assert.equal((await heading(2)).sceneDetails.plotPoint, 'No way back');
  assert.match(await dialog.locator('.study-progress').innerText(), /3 of 3/);
  await shot('scene-by-scene');
  step('the study still works with the words locked');

  await dialog.getByRole('tab', { name: 'The whole script' }).click();
  await dialog.getByLabel('After the first read').fill('Uneasy from the first line. Relieved when she steps aside.');
  await dialog.getByLabel('How the main character changes').fill('From alone and proud to letting her son help.');
  await dialog.getByLabel('Themes').fill('Pride and help.');
  await dialog.getByLabel('Style and language').fill('Short lines. “Forty years. You pick tonight.”');
  await dialog.getByRole('tab', { name: 'Scene by scene' }).click();
  await dialog.getByRole('tab', { name: 'The whole script' }).click();
  await shot('whole-script');

  for (const [button, ext] of [[/PDF/, 'pdf'], [/Word/, 'docx']]) {
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: button }).click()]);
    assert.match(download.suggestedFilename(), new RegExp(`Script Study\\.${ext}$`));
    if (SHOTS) await download.saveAs(`${SHOTS}/study.${ext}`);
    // The message that it was saved sits over the buttons.
    await page.locator('.toast-message button').last().click();
  }
  step('the study saves as PDF and Word');
  await close();

  await pill.waitFor();
  const locked = await text();
  await page.locator('.ProseMirror').click({ position: { x: 300, y: 200 } });
  await page.keyboard.type('zzz');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await text(), locked);
  await page.getByText('locked for study').first().waitFor();
  await shot('words-locked');
  step('typing changes nothing while the words are locked, and says why');

  // A second MARA line would now be given a (CONT'D), which the lock holds back.
  const quiet = await page.evaluate(async () => {
    const { editor } = document.querySelector('.ProseMirror');
    let updates = 0;
    const count = () => { updates++; };
    editor.on('update', count);
    editor.view.dispatch(editor.state.tr.insertText('x', 3));
    await new Promise((done) => { setTimeout(done, 2500); });
    editor.off('update', count);
    return updates;
  });
  assert.equal(quiet, 0);
  step('a refused edit is not reported as made, once or over and over');

  await page.locator('.ProseMirror p, .ProseMirror div').filter({ hasText: /^MARA/ }).last().click({ button: 'right' });
  await page.locator('.ctx-has-sub').filter({ hasText: /^Character/ }).hover();
  await page.getByText('Rename Character...').click();
  const rename = page.locator('.dialog-box').filter({ has: page.locator('#rename-char-input') });
  await rename.locator('#rename-char-input').fill('NORA');
  await rename.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByText('locked for study').first().waitFor();
  assert.ok(await rename.isVisible());
  assert.equal(await text(), locked);
  await rename.getByRole('button', { name: 'Cancel' }).click();
  step('renaming a character stops before it changes anything');

  await page.getByRole('button', { name: 'Unlock', exact: true }).first().click();
  assert.equal(await pill.count(), 0);
  step('the message unlocks them');
  await open();
  await lock.check();
  await close();

  await pill.click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('.ProseMirror').editor.commands.focus(3));
  await page.waitForTimeout(300);
  await page.keyboard.type('zzz');
  assert.notEqual(await text(), locked);
  assert.equal(await pill.count(), 0);
  step('clicking the status bar unlocks them');

  await open();
  await lock.check();
  await page.setViewportSize({ width: 420, height: 800 });
  await page.waitForTimeout(300);
  // The Navigator is a drawer over the page here.
  await page.locator('button.navigator-close:not(.navigator-popout)').first().evaluate((el) => el.click());
  await page.waitForTimeout(400);
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await shot('narrow');
  step('it fits a narrow screen');
  await page.setViewportSize({ width: 1400, height: 900 });
  await close();

  await page.getByText('File', { exact: true }).first().click();
  await page.getByText('New Script').last().click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await page.waitForFunction(() => !document.querySelector('.ProseMirror')?.textContent.includes('Rain on the glass'));
  assert.equal(await pill.count(), 0);
  step('a new script opens over a locked one, and is not locked');

  await page.evaluate(() => {
    const line = (field, t) => ({ type: 'titlePage', attrs: { field }, content: [{ type: 'text', text: t }] });
    document.querySelector('.ProseMirror').editor.commands.setContent({ type: 'doc', content: [
      line('title', 'THE LAMP'), line('author', 'Ana'), { type: 'action', content: [{ type: 'text', text: 'Rain.' }] },
    ] }, { emitUpdate: true });
  });
  await open();
  await lock.check();
  await close();
  const wholeDoc = () => page.evaluate(() => JSON.stringify(document.querySelector('.ProseMirror').editor.getJSON()));
  const titled = await wholeDoc();
  // The start of the line under the title.
  await page.evaluate(() => document.querySelector('.ProseMirror').editor.commands.focus(11));
  await page.keyboard.press('Enter');
  assert.equal(await wholeDoc(), titled);
  step('Enter on a locked title page changes nothing');
} catch (err) {
  await page.screenshot({ path: '/tmp/script-study-e2e.png' });
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
