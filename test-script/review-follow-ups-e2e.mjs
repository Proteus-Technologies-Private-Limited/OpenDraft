/**
 * Two things the unit tests cannot see, as they run without a page: Choice
 * Settings while the words are locked, and reference pictures on a server that
 * only answers a signed-in request.
 *
 *   cd frontend && npx vite --port 5199
 *   OPENDRAFT_TEST_URL=http://127.0.0.1:5199 node test-script/review-follow-ups-e2e.mjs
 *
 * Needs Vite's dev server, whose modules it loads, and Node's `playwright`
 * with a Chromium. The picture requests are answered here, not by a backend.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.OPENDRAFT_TEST_URL ?? 'http://127.0.0.1:5173';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.setDefaultTimeout(10000);
page.on('pageerror', (e) => { console.error('page error', e); process.exitCode = 1; });
const json = () => page.evaluate(() => document.querySelector('.ProseMirror').editor.getJSON().content);
const step = (name) => console.log(`ok - ${name}`);

try {
  const refused = [];
  await page.route('**/api/projects/p1/assets/**', (route) => {
    if (route.request().headers().authorization === 'Bearer test') return route.fulfill({ contentType: 'image/png', body: PIXEL });
    refused.push(route.request().url());
    return route.fulfill({ status: 401, body: '' });
  });
  await page.goto(BASE);
  await page.getByText('Blank Document').click();
  await page.locator('.ProseMirror').waitFor();
  await page.waitForTimeout(800);

  const setLock = (on) => page.evaluate(async (locked) => (await import('/src/utils/wordsLock.ts')).setWordsLocked(locked), on);
  await page.evaluate(async () => {
    const line = (type, text, attrs) => ({ type, attrs, content: [{ type: 'text', text }] });
    const { editor } = document.querySelector('.ProseMirror');
    editor.commands.setContent({ type: 'doc', content: [
      line('sceneHeading', 'INT. HALL - DAY'),
      line('customElement', 'Try the cellar', { customTypeId: 'choice', customLabel: 'Choice' }),
      line('sceneHeading', 'INT. CELLAR - DAY'),
    ] }, { emitUpdate: true });
    let at = null;
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'customElement') at = pos; });
    (await import('/src/stores/branchesStore.ts')).useBranchesStore.getState().edit(at);
  });
  const dialog = page.locator('.choice-dialog');
  await dialog.waitFor();
  await setLock(true);
  const goTo = async (name) => {
    await dialog.getByLabel('Goes to').click();
    await page.getByRole('option', { name }).click();
  };
  await goTo(/new scene/i);
  await dialog.locator('input[type=text]').first().fill('INT. ATTIC - DAY');
  const before = JSON.stringify(await json());
  await dialog.getByRole('button', { name: 'Save' }).click();
  await page.getByText('locked for study').first().waitFor();
  assert.equal(await dialog.locator('input[type=text]').first().inputValue(), 'INT. ATTIC - DAY');
  assert.equal(JSON.stringify(await json()), before);
  step('a new scene is refused while the words are locked, and what was typed stays');

  await goTo(/CELLAR/);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await dialog.waitFor({ state: 'detached' });
  const [, choice, cellar] = await json();
  assert.equal(choice.attrs.branch.to, cellar.attrs.sceneUid);
  await setLock(false);
  step('a link to a scene that is there is still saved');

  await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/stores/projectStore.ts');
    const { useEditorStore } = await import('/src/stores/editorStore.ts');
    const { useSettingsStore } = await import('/src/stores/settingsStore.ts');
    useSettingsStore.setState({ collabAuth: { accessToken: 'test', refreshToken: null, user: null } });
    useProjectStore.setState({ currentProject: { id: 'p1', name: 'Test', properties: {} } });
    useEditorStore.getState().upsertCharacterProfile('MARA', { images: ['a1', 'a2'] });
    useEditorStore.setState({ characterProfilesOpen: true });
  });
  await page.locator('[data-char-name="MARA"]').click();
  const pictures = page.locator('.char-profile-images img');
  await pictures.first().waitFor();
  await page.waitForFunction(() => {
    const all = [...document.querySelectorAll('.char-profile-images img, [data-char-name="MARA"] img')];
    return all.length >= 3 && all.every((img) => img.complete && img.naturalWidth > 0);
  });
  await pictures.first().click();
  await page.waitForFunction(() => document.querySelector('.char-lightbox img')?.naturalWidth > 0);
  assert.deepEqual(refused, []);
  step('reference pictures load where the server asks who is signed in');
} catch (err) {
  await page.screenshot({ path: '/tmp/review-follow-ups-e2e.png' });
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
