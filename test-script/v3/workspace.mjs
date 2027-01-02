/**
 * The 3.0 workspace as it ships: bars, side bar, panels, phone and fold, with
 * an accessibility check of each screen. The older browser suites run on the
 * Classic layout; this one covers the default.
 *
 *     node test-script/v3/workspace.mjs frontend/dist
 *
 * Exits 1 when a check fails. Screenshots of failures go to test-script/output/v3/.
 */
import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { openEditor, playwright, serve } from './harness.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'test-script/output/v3');
const AXE = path.join(ROOT, 'frontend/node_modules/axe-core/axe.min.js');
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const NEW = { 'opendraft:welcomed': '' };

const settle = (page, ms = 400) => page.waitForTimeout(ms);
/** Open the sample script from the welcome screen. */
const sample = async (page) => { await page.locator('.welcome-choice-btn').nth(1).click(); await settle(page, 1200); };
const openPanels = (page) => page.evaluate(() => [...document.querySelectorAll('.panel-open')].map((e) => e.className.split(' ')[0]));
const customise = async (page) => {
  await page.locator('.toolbar').click({ button: 'right', position: { x: 4, y: 4 } });
  await page.getByRole('menuitem', { name: 'Customise toolbar…', exact: true }).click();
  await page.locator('.layout-dialog').waitFor();
};
/** No WCAG A or AA fault in either theme. Page zoom is locked on purpose (index.html). */
async function audit(page, where) {
  await page.addScriptTag({ path: AXE });
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await settle(page, 300);
    const faults = await page.evaluate(async () => (await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }, rules: { 'meta-viewport': { enabled: false } },
    })).violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`)));
    assert.deepEqual(faults, [], `${where}, ${theme}`);
  }
}

const CHECKS = {
  'the bars, the side bar and its panels': [{}, async (page) => {
    assert.deepEqual(await page.locator('[data-menu-top]').evaluateAll((els) => els.map((e) => e.dataset.menuTop)),
      ['File', 'Edit', 'Format', 'View', 'Story', 'Production', 'Help']);
    await audit(page, 'editor');
    const icons = page.locator('.side-bar-btn');
    await icons.nth(0).click(); await settle(page);
    assert.equal(await page.locator('.script-notes-panel').isVisible(), true);
    await icons.nth(1).click(); await settle(page);
    assert.equal(await page.locator('.char-profiles-panel').isVisible(), true);
    assert.equal(await page.locator('.script-notes-panel').count(), 0, 'one side panel at a time');
    await icons.nth(1).click(); await settle(page);
    assert.equal(await page.locator('.char-profiles-panel').count(), 0);
    await page.getByRole('button', { name: 'Keep several panels open' }).click();
    await icons.nth(0).click(); await icons.nth(1).click(); await settle(page);
    assert.equal(await page.locator('.script-notes-panel, .char-profiles-panel').count(), 2, 'two panels when the writer asks');
  }],
  'Share, Settings and Find a command stay as the window narrows': [{}, async (page) => {
    for (const width of [1100, 900, 768, 600, 420]) {
      await page.setViewportSize({ width, height: 800 }); await settle(page, 250);
      for (const control of ['.title-command', '.title-share', '.title-settings']) {
        // A trial click fails when something lies over the button.
        await page.locator(control).click({ trial: true, timeout: 2000 });
      }
      assert.ok(await page.locator('.menu-label').first().isVisible(), `menu names at ${width}`);
    }
  }],
  'a scene opens in Scene Details, and its wide view closes with Escape': [{ storage: NEW }, async (page) => {
    await sample(page);
    await page.locator('.navigator-scene').nth(2).hover();
    await page.locator('.navigator-scene').nth(2).locator('.scene-details-open').click(); await settle(page);
    assert.match(await page.locator('.sp-scene-heading').textContent(), /MARCUS/);
    await page.locator('.scene-details-panel .sp-wide-btn').click(); await settle(page);
    assert.equal((await page.locator('.scene-details-panel').boundingBox()).x, 0);
    await page.keyboard.press('Escape'); await settle(page);
    assert.equal(await page.locator('.scene-details-panel.sp-wide-overlay').count(), 0);
  }],
  'typing on a tablet: elements above the keyboard, the side bar aside': [{ storage: NEW, viewport: { width: 842, height: 701 }, hasTouch: true, isMobile: true }, async (page) => {
    await sample(page);
    await page.locator('.ProseMirror').getByText('NIGHTFALL').first().click();
    await page.evaluate(() => document.documentElement.classList.add('keyboard-open')); await settle(page);
    assert.equal(await page.locator('.phone-elements').isVisible(), true);
    assert.equal(await page.locator('.side-bar').count(), 0);
    const spill = await page.locator('.menu-bar').evaluate((bar) => bar.scrollWidth - bar.clientWidth);
    assert.ok(spill <= 1, `the bar makes room for the button: ${spill}px over`);
    await page.getByLabel('Show the side bar of panel icons').click(); await settle(page);
    assert.equal(await page.locator('.side-bar').isVisible(), true);
    await page.evaluate(() => document.documentElement.classList.remove('keyboard-open')); await settle(page);
    assert.equal(await page.locator('.phone-elements').count(), 0);
  }],
  'customising the toolbar, panels and footer': [{}, async (page) => {
    await customise(page);
    await audit(page, 'toolbar tab');
    await page.locator('#layout-tab-panels').click(); await settle(page);
    // A tick box once took a column of this tab and crushed the rest to 4px.
    const narrow = await page.locator('.layout-group-name').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width < 40).length);
    assert.equal(narrow, 0, 'every group name has room');
    await audit(page, 'panels tab');
    await page.getByLabel('Show the side bar of panel icons').uncheck(); await settle(page);
    assert.equal(await page.locator('.side-bar').count(), 0);
    await page.getByLabel('Show the side bar of panel icons').check(); await settle(page);
    assert.equal(await page.locator('.side-bar').count(), 1);
    await page.locator('#layout-tab-status').click(); await settle(page);
    await audit(page, 'footer tab');
  }],
  'a narrow window: a click on the dimmed page closes the panel': [{ viewport: { width: 900, height: 800 } }, async (page) => {
    await settle(page);
    if ((await openPanels(page)).length === 0) { await page.locator('.side-bar-btn').first().click(); await settle(page, 600); }
    const [left] = await openPanels(page);
    await page.mouse.click(left === 'scene-navigator' ? 600 : 200, 500); await settle(page, 600);
    assert.deepEqual(await openPanels(page), []);
    await page.locator('.side-bar-btn').first().click(); await settle(page, 600);
    assert.deepEqual(await openPanels(page), ['script-notes-panel']);
  }],
  'high contrast': [{ storage: { 'opendraft:accessibility': JSON.stringify({ contrast: 'more' }) } }, async (page) => {
    assert.equal(await page.evaluate(() => document.documentElement.dataset.contrast), 'more');
    await page.locator('.side-bar-btn').first().click(); await settle(page);
    await audit(page, 'high contrast');
  }],
  'coming from 2.x: the card, and Classic': [{ storage: { 'opendraft:whatMoved3Shown': null } }, async (page) => {
    await audit(page, 'card');
    await page.locator('.what-moved .dialog-btn').first().click(); await settle(page, 600);
    assert.equal(await page.locator('.what-moved').count(), 0);
    assert.equal(await page.locator('.side-bar').count(), 0);
    assert.equal(await page.locator('.toolbar .font-picker-trigger').count(), 1);
    await page.reload(); await settle(page, 1200);
    assert.equal(await page.locator('.what-moved').count(), 0);
    assert.equal(await page.locator('.side-bar').count(), 0, 'Classic is kept');
  }],
  'a phone: both bars, More, and the elements': [{ ...PHONE, storage: NEW }, async (page) => {
    await sample(page);
    assert.equal(await page.locator('.phone-tab').count(), 5);
    await audit(page, 'phone');
    await page.locator('.phone-tab').last().tap(); await settle(page);
    await audit(page, 'More');
    await page.getByText('Customise toolbar…').first().tap(); await settle(page);
    await audit(page, 'phone bar tab');
    await page.keyboard.press('Escape'); await settle(page);
    await page.locator('.phone-tab').first().tap(); await settle(page, 600);
    assert.equal(await page.locator('.scene-navigator').evaluate((e) => Math.round(e.getBoundingClientRect().width)), 390);
    await page.getByText('EXT. CITY STREET - NIG').first().tap(); await settle(page, 900);
    assert.equal(await page.locator('.scene-navigator.panel-open').count(), 0, 'choosing a scene closes the list');
    await page.locator('.ProseMirror .action').nth(1).tap(); await settle(page);
    assert.equal(await page.locator('.phone-elements').isVisible(), true);
    await audit(page, 'writing on a phone');
  }],
  'a foldable: open, half folded, and its cover screen': [{ viewport: { width: 951, height: 669 }, hasTouch: true, isMobile: true, storage: NEW }, async (page) => {
    const cdp = await page.context().newCDPSession(page);
    const posture = async (orientation, type) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 951, height: 669, deviceScaleFactor: 1, mobile: true, screenWidth: 951, screenHeight: 669,
        displayFeature: { orientation, offset: orientation === 'vertical' ? 465 : 324, maskLength: 20 } });
      await cdp.send('Emulation.setDevicePostureOverride', { posture: { type } });
      await settle(page, 900);
    };
    await posture('vertical', 'continuous'); await page.reload(); await settle(page, 1500); await sample(page);
    assert.equal(await page.locator('html.foldable').count(), 1);
    assert.equal(await page.locator('.toolbar').isVisible(), true);
    // 2.x had Notes and Tags on the toolbar here, so each posture needs a button for its panels.
    await page.locator('.side-bar-btn').first().tap(); await settle(page, 600);
    assert.equal(await page.locator('.fold-panel-dock .script-notes-panel').isVisible(), true);
    await audit(page, 'open foldable');
    await posture('vertical', 'folded');
    assert.equal(await page.locator('html.fold-book').count(), 1);
    assert.equal(await page.locator('.side-bar').count(), 0, 'not across the hinge');
    // Pixel Fold: 421px a side, touch-sized buttons. Reduced motion once made the bar read its old widths.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 842, height: 701, deviceScaleFactor: 1, mobile: true, screenWidth: 842, screenHeight: 701,
      displayFeature: { orientation: 'vertical', offset: 420, maskLength: 2 } });
    await cdp.send('Emulation.setDevicePostureOverride', { posture: { type: 'folded' } });
    await settle(page, 900);
    const menus = await page.locator('.menu-bar').evaluate((bar) => ({ scrolls: bar.classList.contains('menu-bar--scroll'),
      help: bar.querySelector('[data-menu-top="Help"]').getBoundingClientRect().right, buttons: bar.querySelector('.title-command').getBoundingClientRect().left,
      end: bar.querySelector('.auth-indicator').getBoundingClientRect().right }));
    assert.ok(!menus.scrolls && menus.help <= menus.buttons && menus.end <= 420, `every menu beside the buttons: ${JSON.stringify(menus)}`);
    await page.emulateMedia({ reducedMotion: null });
    await posture('vertical', 'folded');
    const tags = page.getByRole('button', { name: 'Tags', exact: true });
    if (!await tags.first().isVisible().catch(() => false)) { await page.locator('.toolbar-overflow-btn').tap(); await settle(page); }
    assert.ok(await page.locator('.toolbar, .toolbar-overflow-menu').getByText('Tags').or(tags).count() > 0, 'a way to Tags');
    await page.screenshot({ path: path.join(OUT, 'book.png') });
    await page.keyboard.press('Escape');
    await posture('horizontal', 'folded');
    assert.equal(await page.locator('html.fold-laptop').count(), 1);
    assert.equal(await page.locator('.toolbar--laptop').getByRole('button', { name: 'Tags', exact: true }).isVisible(), true);
    await page.screenshot({ path: path.join(OUT, 'laptop.png') });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 800 });
    await settle(page, 900);
    assert.equal(await page.locator('.phone-tabs').isVisible(), true);
    await audit(page, 'cover screen');
  }],
};

const dir = process.argv[2];
if (!dir) { console.error('Usage: workspace.mjs <3.0 build>'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const server = await serve(path.resolve(dir));
const browser = await playwright().chromium.launch({ args: ['--enable-experimental-web-platform-features'] });
let failed = 0;
try {
  await Promise.all(Object.entries(CHECKS).map(async ([name, [context, check]]) => {
    let app;
    try {
      app = await openEditor(browser, server.base, context);
      await check(app.page);
      assert.deepEqual(app.errors, [], 'page errors');
      console.log(`ok    ${name}`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL  ${name}\n      ${String(err.message).split('\n').slice(0, 12).join('\n      ')}`);
      await app?.page.screenshot({ path: path.join(OUT, `${name.replace(/\W+/g, '-')}.png`) }).catch((e) => console.log(`      no screenshot: ${e.message.split('\n')[0]}`));
    } finally { await app?.close(); }
  }));
} finally { await browser.close(); server.close(); }
process.exit(failed ? 1 : 0);
