/**
 * The app as the web server ships it: the real backend with the built frontend
 * in its static folder. Types a script, lets it save, reloads it, and opens the
 * same script in 2.x and back. Runs in Chromium, Firefox and WebKit.
 *
 *     node test-script/v3/combined.mjs <3.0 address> [<2.x address over the same data>]
 *
 * Needs the sync server too (test-script/built-app-sync/local_stack.sh starts
 * both). Creates an account, and a project that it deletes again. Exits 1 on a failure.
 */
import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { playwright } from './harness.mjs';

const [now, old] = process.argv.slice(2).map((u) => u.replace(/\/$/, ''));
if (!now) { console.error('Usage: combined.mjs <3.0 address> [<2.x address>]'); process.exit(2); }
const OUT = path.resolve(import.meta.dirname, '../output/v3');
fs.mkdirSync(OUT, { recursive: true });
let auth;
const api = async (route, method = 'GET', body) => {
  const headers = { 'content-type': 'application/json', ...(auth && { authorization: `Bearer ${auth.accessToken}` }) };
  const res = await fetch(`${now}/api${route}`, { method, headers, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${await res.text()}`);
  return res.json();
};
const text = (content) => JSON.stringify(content ?? '');
async function saved(project, id, words) {
  for (let i = 0; i < 60; i += 1) {
    if (text((await api(`/projects/${project}/scripts/${id}`)).content).includes(words)) return;
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`"${words}" did not reach the server in 30 seconds`);
}

async function run(name) {
  // OPENDRAFT_CHROMIUM names a Chromium when Playwright's own is not installed, as in the Python suites.
  const browser = await playwright()[name].launch({ executablePath: (name === 'chromium' && process.env.OPENDRAFT_CHROMIUM) || undefined });
  const project = (await api('/projects/', 'POST', { name: `Combined ${name}` })).id;
  const errors = [];
  try {
    const content = { type: 'doc', content: [
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. KITCHEN - DAY' }] },
      { type: 'action', content: [{ type: 'text', text: 'First line.' }] }] };
    const id = (await api(`/projects/${project}/scripts/`, 'POST', { title: 'Round trip', content })).meta.id;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((signedIn) => {
      for (const [k, v] of Object.entries({ 'opendraft:collabAuth': signedIn, 'opendraft:language': 'en', 'opendraft:welcomed': 'true', 'opendraft:formatPreferencesInitialized': '1', 'opendraft:whatMoved3Shown': '1', 'opendraft:autoSaveIntervalSeconds': '5' }))
        if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
    }, JSON.stringify(auth));
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(e.message));
    const write = async (base, before, words) => {
      await page.goto(`${base}/project/${project}/edit/${id}`);
      const line = page.locator('.ProseMirror .action').last();
      await line.getByText(before).waitFor();
      await line.click();
      await page.keyboard.press('End');
      await page.keyboard.type(` ${words}`);
      await page.keyboard.press('ControlOrMeta+s');
      await saved(project, id, words);
    };
    await write(now, 'First line.', 'Written in three.');
    assert.equal(await page.locator('[data-menu-top="Story"]').count(), 1, 'the 3.0 menus');
    await page.reload();
    await page.locator('.ProseMirror').getByText('Written in three.').waitFor();
    await page.screenshot({ path: path.join(OUT, `combined-${name}.png`) });
    if (old) {
      await write(old, 'Written in three.', 'Then in two.');
      assert.equal(await page.locator('[data-menu-top="Story"]').count(), 0, 'the 2.x menus');
      await write(now, 'Then in two.', 'And three again.');
    }
    assert.deepEqual(errors, [], 'page errors');
    console.log(`ok    ${name}: written, saved, reloaded${old ? ', edited in 2.x and back' : ''}`);
    return true;
  } catch (err) {
    console.log(`FAIL  ${name}: ${String(err.message).split('\n').slice(0, 8).join('\n      ')}${errors.length ? `\n      page errors: ${errors.join(' | ')}` : ''}`);
    for (const ctx of browser.contexts()) for (const p of ctx.pages()) await p.screenshot({ path: path.join(OUT, `combined-${name}-failed.png`) }).catch((e) => console.log(`      no screenshot: ${e.message.split('\n')[0]}`));
    return false;
  } finally {
    await browser.close();
    await api(`/projects/${project}`, 'DELETE').catch((e) => console.log(`      project not deleted: ${e.message}`));
  }
}
// A throwaway account: the server takes scripts only from someone signed in.
auth = await api('/auth/register', 'POST', { email: `v3-${Date.now()}@example.test`, password: `Aa1-${Math.random().toString(36).slice(2)}-${Date.now()}`, displayName: 'Combined test' });
const results = await Promise.all(['chromium', 'firefox', 'webkit'].map(run));
process.exit(results.every(Boolean) ? 0 : 1);
