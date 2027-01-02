/**
 * Serves a built copy of the web app and opens it in Chromium, without a
 * backend: the few start-up reads are answered here. For the 3.0 checks in
 * this folder, which compare the app with the 2.x build it has to match.
 */
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';

const require = createRequire(path.resolve(import.meta.dirname, '../node_modules/x.js'));
export function playwright() {
  for (const from of [process.env.PLAYWRIGHT_FROM && path.join(process.env.PLAYWRIGHT_FROM, 'x.js'), import.meta.dirname + '/../node_modules/x.js']) {
    try { if (from) return createRequire(from)('playwright'); } catch { /* try the next place */ }
  }
  try { return require('playwright'); } catch {
    throw new Error('Playwright was not found. Run npm i in test-script, or set PLAYWRIGHT_FROM to a node_modules folder that has it.');
  }
}

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
};
const API = {
  '/api/demo-info': { demo: false, message: null },
  '/api/formatting-templates/': [],
  '/api/auth/config': { googleEnabled: false, emailVerificationRequired: false, smtpConfigured: false },
  '/api/plugins': [],
  '/api/projects/': [],
  '/api/health': { status: 'ok' },
};

/** A server for `dir` (a vite build). Resolves to its address and a close(). */
export async function serve(dir) {
  if (!fs.existsSync(path.join(dir, 'index.html'))) throw new Error(`No built app in ${dir}. Run npx vite build --outDir ${dir} in frontend.`);
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url.startsWith('/api/')) {
      const body = API[url] ?? API[url + '/'];
      res.writeHead(body === undefined ? 404 : 200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(body ?? { detail: 'Not found' }));
    }
    let file = path.join(dir, url);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dir, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** Opens the editor on an empty script, past the first-run dialogs. */
export async function openEditor(browser, base, { storage = {}, script, format = 'Industry Standard', ...context } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1480, height: 960 }, ...context });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The app looks for its API on port 8008 of the page's host in development builds.
  await page.route(/:8008\//, (route) => {
    const url = new URL(route.request().url()).pathname;
    const body = API[url] ?? API[url + '/'];
    return route.fulfill({ status: body === undefined ? 404 : 200, json: body ?? {} });
  });
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) if (value !== null && localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }, { 'opendraft:language': 'en', 'opendraft:welcomed': 'true', 'opendraft:formatPreferencesInitialized': '1', 'opendraft:whatMoved3Shown': '1', ...storage });
  await page.goto(base + '/');
  await page.locator('.ProseMirror').first().waitFor();
  const welcome = page.locator('.welcome-dialog, .welcome-overlay').first();
  if (await welcome.isVisible().catch(() => false)) await page.keyboard.press('Escape');
  if (script) {
    await page.locator('.ProseMirror').first().click();
    await page.keyboard.insertText(script);
  }
  return { page, errors, ctx, close: () => ctx.close() };
}
