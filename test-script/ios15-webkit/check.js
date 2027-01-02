// Load a built frontend (dist/) in an old WebKit and report whether it starts.
// Runs inside the Playwright Docker image — see run.sh.
//
//   node check.js <distDir> <label> <outDir>
//
// Exit 0 = the app rendered and its <dialog> windows work; 1 = they do not, or
// it did not start ("Loading timed out" / "failed to start" overlay, or an
// empty #root). WIDTH and HEIGHT set the screen, SHOTS=1 pictures each window.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { webkit } = require('playwright-core');

const [distDir, label, outDir] = process.argv.slice(2);
if (!distDir || !label || !outDir) {
  console.error('usage: node check.js <distDir> <label> <outDir>');
  process.exit(2);
}

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};

function serve(root) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const urlPath = decodeURIComponent(req.url.split('?')[0]);
        let file = path.join(root, urlPath);
        if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
        // SPA: unknown paths (and /api/* — there is no backend here) get index.html or 404.
        if (urlPath.startsWith('/api/')) { res.writeHead(404); res.end(); return; }
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
      } catch (e) {
        res.writeHead(500); res.end(String(e));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// The windows built on the browser's own <dialog>, which Safari 15.0–15.3 does
// not have (utils/dialogFallback.ts). Element numbering, the external-save
// review and backup recovery need a document or a native app to open, so a
// plain dialog that is removed without close(), as those are, stands in.
const DIALOGS = [
  ['House Style', ['Story', 'House Style']], ['Shorten Script', ['Story', 'Shorten Script']],
  ['Storyboard', ['Production', 'Storyboard']], ['Remove Elements', ['Story', 'Remove Elements']],
  ['Script Health', ['Production', 'Script Health']], ['removed without close()', null],
];

async function checkDialogs(page) {
  const failed = [];
  // The browser's own dialog moves Tab on to its own controls, so only the fallback's is followed.
  const native = await page.evaluate(() => typeof HTMLDialogElement !== 'undefined');
  // A real click on the menu bar's last menu, or a phone's menu button: does the app get it?
  const appTakesClick = async () => {
    const at = await page.evaluate(() => {
      window.__reached = 0;
      if (!window.__counting) { window.__counting = true; document.addEventListener('click', (e) => { if (!e.target.closest('dialog')) window.__reached++; }, true); }
      const e = document.querySelector('.menu-fab') || [...document.querySelectorAll('.menu-bar *')].find((x) => !x.children.length && x.textContent.trim() === 'Help');
      const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];
    });
    await page.mouse.click(at[0], at[1]); await page.waitForTimeout(300);
    return page.evaluate(() => window.__reached > 0);
  };
  await page.evaluate(() => {
    const blank = [...document.querySelectorAll('button')].find((b) => /Blank Document/.test(b.innerText)); if (blank) blank.click();
  });
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });
  for (const [name, route] of DIALOGS) {
    const problems = []; let box = ''; const must = (ok, what) => { if (!ok) problems.push(what); };
    try {
      if (route) {
        await page.evaluate(() => { const fab = document.querySelector('.menu-fab'); if (fab && !document.querySelector('.menu-bar--floating')) fab.click(); });
        for (const [depth, label] of route.entries()) {
          await page.waitForFunction(([d, l]) => {
            const from = document.querySelectorAll(d ? '.menu-dropdown [role^=menuitem]' : '.menu-bar *');
            // The shortest match: an open submenu sits inside its parent's item.
            const hit = [...from].filter((e) => (d ? e.textContent.includes(l) : !e.children.length && e.textContent.trim() === l) && e.getClientRects().length)
              .sort((a, b) => a.textContent.length - b.textContent.length)[0];
            if (hit) hit.click(); return !!hit;
          }, [depth, label], { timeout: 8000, polling: 250 });
          await page.waitForTimeout(300);
        }
      } else {
        await page.evaluate(() => {
          const d = document.createElement('dialog'); d.className = 'external-save-review'; d.id = 'standin';
          d.innerHTML = '<h2>Stand-in</h2><button>One</button><button>Two</button>' + '<p>Long text.</p>'.repeat(60);
          document.getElementById('root').firstElementChild.append(d); d.showModal();
        });
      }
      await page.waitForSelector('dialog[open]', { timeout: 8000 }); await page.waitForTimeout(500);
      const at = await page.evaluate(() => {
        const d = document.querySelector('dialog[open]'), r = d.getBoundingClientRect(), on = (x, y) => d.contains(document.elementFromPoint(x, y));
        return { onScreen: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.width > 100,
          onTop: on(r.left + r.width / 2, r.top + r.height / 2) && on(r.left + 12, r.top + 12) && on(r.right - 24, r.bottom - 12),
          focus: d.contains(document.activeElement), box: [r.left, r.top, r.right, r.bottom].map(Math.round) };
      });
      box = ` ${at.box}`; must(at.onScreen, `off screen ${at.box}`); must(at.onTop, 'covered by something'); must(at.focus, 'focus is outside');
      if (!native) must(!await appTakesClick(), 'the app behind it takes clicks');
      for (let i = 0; i < 30 && !native; i++) {
        await page.keyboard.press(i < 15 ? 'Tab' : 'Shift+Tab');
        if (!await page.evaluate(() => document.querySelector('dialog[open]').contains(document.activeElement))) { problems.push(`Tab ${i} left it`); break; }
      }
      if (process.env.SHOTS) await page.screenshot({ path: path.join(outDir, `${label}-${name.replace(/\W+/g, '-')}.png`) });
      await page.evaluate(() => document.querySelector('dialog[open] button').focus());
      if (route) await page.keyboard.press('Escape'); else await page.evaluate(() => document.getElementById('standin').remove());
      await page.waitForTimeout(400);
      must(await page.evaluate(() => !document.querySelector('dialog')), 'still there after closing');
      must(await page.evaluate(() => !!document.querySelector('.ProseMirror')), 'the app is gone');
      must(await appTakesClick(), 'the app does not take clicks afterwards');
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    } catch (e) { problems.push(e.message.split('\n')[0]); }
    console.error(`[${label}] ${problems.length ? 'FAIL' : 'pass'} ${name}${box}${problems.length ? ': ' + problems.join('; ') : ''}`);
    if (problems.length) failed.push(`${name}: ${problems.join('; ')}`);
    if (!await page.evaluate(() => !!document.querySelector('.ProseMirror'))) { failed.push('the app is gone'); break; }
  }
  return failed;
}

(async () => {
  let server, browser;
  let exitCode = 1;
  try {
    server = await serve(path.resolve(distDir));
    const url = `http://127.0.0.1:${server.address().port}/`;
    browser = await webkit.launch();
    const page = await browser.newPage({ viewport: { width: Number(process.env.WIDTH) || 390, height: Number(process.env.HEIGHT) || 844 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

    // STRIP_BUILTINS=1 removes what Safari 15.0–15.3 does not have before any
    // page script runs, so index.html's polyfills are what the app gets.
    if (process.env.STRIP_BUILTINS === '1') {
      await page.addInitScript(() => {
        const TA = Object.getPrototypeOf(Int8Array.prototype);
        delete Array.prototype.at; delete Array.prototype.findLast; delete Array.prototype.findLastIndex;
        delete String.prototype.at; delete TA.at; delete TA.findLast; delete TA.findLastIndex;
        delete Object.hasOwn; delete window.structuredClone; delete Promise.withResolvers;
        try { delete Crypto.prototype.randomUUID; } catch (_) { /* not present */ }
        if (window.HTMLDialogElement) {
          for (const k of ['showModal', 'show', 'close']) delete HTMLDialogElement.prototype[k];
          delete window.HTMLDialogElement;
        }
        window.__strippedBuiltins = typeof [].at === 'undefined' && typeof structuredClone === 'undefined';
      });
    }

    await page.goto(url, { waitUntil: 'load', timeout: 60000 });

    // Which of the features the bug report hinges on does this engine have?
    const features = await page.evaluate(() => {
      const syntax = (src) => { try { new Function(src); return true; } catch (_) { return false; } };
      return {
        userAgent: navigator.userAgent,
        // Probed on a fresh iframe so the app's polyfills do not mask the answer.
        native: (() => {
          const f = document.createElement('iframe');
          document.body.appendChild(f);
          const w = f.contentWindow;
          const out = {
            'Array#at': typeof w.Array.prototype.at === 'function',
            'Object.hasOwn': typeof w.Object.hasOwn === 'function',
            structuredClone: typeof w.structuredClone === 'function',
            'crypto.randomUUID': !!(w.crypto && typeof w.crypto.randomUUID === 'function'),
            'Promise.withResolvers': typeof w.Promise.withResolvers === 'function',
          };
          f.remove();
          return out;
        })(),
        'regex lookbehind': syntax('/(?<=a)b/'),
        'class static block': syntax('class A { static { } }'),
      };
    });

    // index.html's own timeout fires at 8 s; give it margin.
    await page.waitForTimeout(12000);
    const state = await page.evaluate(() => {
      const fatal = document.getElementById('_fatal');
      return {
        rootChildren: document.getElementById('root').children.length,
        overlay: fatal ? fatal.innerText.slice(0, 600) : null,
        bodyText: document.body.innerText.slice(0, 300),
      };
    });

    fs.mkdirSync(outDir, { recursive: true });
    const shot = path.join(outDir, `${label}.png`);
    await page.screenshot({ path: shot });

    state.strippedBuiltins = await page.evaluate(() => window.__strippedBuiltins === true);
    state.polyfilled = await page.evaluate(() => ({
      'Array#at': typeof [].at === 'function', structuredClone: typeof structuredClone === 'function',
      'Object.hasOwn': typeof Object.hasOwn === 'function', 'crypto.randomUUID': typeof crypto.randomUUID === 'function',
      'Promise.withResolvers': typeof Promise.withResolvers === 'function',
    }));
    const ok = state.rootChildren > 0 && !state.overlay;
    const dialogs = ok ? await checkDialogs(page) : ['not tried'];
    exitCode = ok && !dialogs.length ? 0 : 1;
    console.log(JSON.stringify({ label, result: !ok ? 'FAILED' : dialogs.length ? 'DIALOGS FAILED' : 'RENDERED', dialogs, features, ...state, errors: errors.slice(0, 8), screenshot: shot }, null, 2));
  } catch (e) {
    console.error(`[${label}] check crashed:`, e && e.stack ? e.stack : e);
    exitCode = 2;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.close();
  }
  process.exit(exitCode);
})();
