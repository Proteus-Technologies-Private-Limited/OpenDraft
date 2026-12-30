/**
 * Split Between Writers, driven through the real web UI: what the unit tests
 * cannot see, as they run without a page.
 *
 *   cd frontend && npx vite --port 5199
 *   OPENDRAFT_TEST_URL=http://127.0.0.1:5199 node test-script/writer-split-e2e.mjs
 *
 * Needs Node's `playwright` with a Chromium.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.OPENDRAFT_TEST_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.setDefaultTimeout(10000);
const dialog = page.locator('.writer-split-dialog');
const boxes = dialog.locator('.writer-split-scene input');
const nameBox = dialog.getByPlaceholder('Name of a writer');
const toastUndo = page.locator('.toast-action', { hasText: 'Undo' });
const scenes = () => page.evaluate(() => document.querySelector('.ProseMirror').editor.getJSON().content
  .filter((n) => n.type === 'sceneHeading').map((n) => [n.attrs.sceneDetails?.fields?.writer ?? '', n.attrs.sceneDetails?.status ?? '']));
const step = (name) => console.log(`ok - ${name}`);

async function menu(...path) {
  await page.getByText(path[0], { exact: true }).first().click();
  await page.getByText(path[1], { exact: true }).last().hover();
  await page.getByText(path[2]).last().click();
}

try {
  await page.goto(BASE);
  await page.getByText('Blank Document').click();
  await page.locator('.ProseMirror').waitFor();
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const n = (type, text, attrs) => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
    const s = (heading, attrs) => [n('sceneHeading', heading, attrs), n('action', 'They wait.')];
    // No statuses or fields yet: adding a writer is what turns them on.
    document.querySelector('.ProseMirror').editor.commands.setContent({
      type: 'doc',
      content: [...s('INT. A - DAY'), ...s('INT. B - DAY'), ...s('INT. CUT - DAY', { omitted: true }), ...s('INT. C - DAY')],
    }, { emitUpdate: true });
    document.querySelector('.ProseMirror').editor.commands.setTextSelection(3);
  });

  await menu('View', 'Panels', 'Scene Details');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Split between writers' }).click();
  assert.equal(await boxes.count(), 3);
  step('an omitted scene is not listed');

  await boxes.nth(0).check();
  await nameBox.fill('Ana');
  await nameBox.press('Enter');
  await dialog.getByLabel('Rename Ana').waitFor();
  assert.equal(await boxes.nth(0).isChecked(), true);
  assert.equal(await nameBox.evaluate((el) => el === document.activeElement), true);
  step('adding the first writer keeps the ticked scenes and the name box');

  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  assert.deepEqual((await scenes())[0], ['Ana', '']);
  await page.evaluate(() => {
    const { editor } = document.querySelector('.ProseMirror');
    const details = editor.state.doc.firstChild.attrs.sceneDetails;
    editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'sceneDetails', { ...details, status: 'outline' }).setMeta('addToHistory', false));
  });
  await toastUndo.last().click();
  assert.deepEqual((await scenes())[0], ['', 'outline']);
  step('Undo in the message restores the writer and keeps a status set since');

  await boxes.nth(0).check();
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await dialog.getByRole('button', { name: 'Remove Ana' }).click();
  assert.deepEqual((await scenes())[0], ['', 'outline']);
  await toastUndo.last().click();
  await dialog.getByLabel('Rename Ana').waitFor();
  assert.deepEqual((await scenes())[0], ['Ana', 'outline']);
  step('Undo puts a removed writer back with their scenes');
  await dialog.getByRole('button', { name: 'Close' }).click();

  await menu('Tools', 'Analytics', /^Reports/);
  await page.getByRole('option', { name: /Split Between Writers/ }).click();
  const table = page.locator('.reports-dialog table');
  const row = async () => (await table.locator('tbody tr', { hasText: 'Ana' }).innerText()).split('\t').slice(0, 3).map((c) => c.trim());
  assert.deepEqual(await row(), ['Ana', '1', '0']);
  await page.locator('.reports-control').click();
  await dialog.locator('.writer-split-from [role=combobox]').click();
  await page.getByRole('option', { name: 'Outline', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(500);
  assert.deepEqual(await row(), ['Ana', '1', '1']);
  step('the report follows a change to what counts as finished');

  await page.locator('.reports-control').click();
  await boxes.nth(1).check();
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(500);
  assert.equal((await row())[1], '2');
  await toastUndo.last().click();
  await page.waitForTimeout(500);
  assert.equal((await row())[1], '1');
  step('the report follows an Undo pressed after the window closed');
} catch (err) {
  await page.screenshot({ path: '/tmp/writer-split-e2e.png' });
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
