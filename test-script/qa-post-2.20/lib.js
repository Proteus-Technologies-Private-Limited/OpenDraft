// Additions to qa-post-2.18/qa-lib.js for the 2.21 pass: menus by path, a
// script that exercises the new features, and saved files kept in memory.
Object.assign(QA, (() => {
  const { sleep, text, visible } = QA;
  const raw = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const items = () => [...document.querySelectorAll('[role=menu] [role^=menuitem]')].filter(visible);

  async function closeMenus() {
    for (let i = 0; i < 4 && document.querySelector('.menu-dropdown'); i++) {
      (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      document.body.click();
      await sleep(80);
    }
  }
  function hover(el) {
    for (const [C, t] of [[PointerEvent, 'pointerover'], [MouseEvent, 'mouseover'], [MouseEvent, 'mousemove']]) el.dispatchEvent(new C(t, { bubbles: true, pointerType: 'mouse' }));
  }
  /** Open a menu and follow a path; returns the last item without choosing it. */
  async function reach(top, ...path) {
    await closeMenus();
    const bar = [...document.querySelectorAll('.menu-bar [role=menuitem]')].find((e) => visible(e) && raw(e) === top);
    if (!bar) throw new Error(`no ${top} menu`);
    bar.click();
    await sleep(120);
    let el = bar;
    for (const [i, want] of path.entries()) {
      const rest = (x) => raw(x).replace(/^✓ ?/, '').slice(want.length);
      // "New" is not "New Window": a whole label wins over one that only starts the same.
      const match = () => { const hits = items().filter((x) => raw(x).replace(/^✓ ?/, '').startsWith(want)); return (hits.filter((x) => !/^ ?[\p{L}\p{N}]/u.test(rest(x))).pop()) || hits.pop(); };
      el = await QA.waitFor(match, 3000, `${top} > ${path.slice(0, i + 1).join(' > ')}`);
      if (i < path.length - 1) {
        const before = items().length;
        hover(el);
        await sleep(60);
        if (!items().some((x) => raw(x).replace(/^✓ ?/, '').startsWith(path[i + 1])) || items().length === before) el.click();
        await sleep(180);
      }
    }
    return el;
  }
  async function choose(...path) { const el = await reach(...path); el.click(); await sleep(350); return el; }
  /** What a submenu lists. */
  async function submenu(top, ...path) {
    const el = await reach(top, ...path);
    const before = new Set(items());
    hover(el); await sleep(60);
    if (items().every((x) => before.has(x))) { el.click(); await sleep(200); }
    const parent = el.getAttribute('aria-haspopup') ? items().filter((x) => !before.has(x)) : [];
    const list = (parent.length ? parent : items()).map(raw);
    await closeMenus();
    return list;
  }
  async function closeDialogs() {
    for (let i = 0; i < 6; i++) {
      const d = QA.dialog();
      if (!d) return;
      const b = [...d.querySelectorAll('button')].filter(visible).find((x) => /^(cancel|close|done|×|discard)$/i.test(text(x)));
      if (b) b.click(); else (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sleep(200);
    }
  }
  const button = (label, root = QA.dialog() || document) => [...root.querySelectorAll('button')].filter(visible).find((b) => text(b) === label || raw(b) === label || raw(b).startsWith(label));
  const field = (label, root = QA.dialog() || document) => [...root.querySelectorAll('input, textarea, select')].find((i) => {
    const l = (i.getAttribute('aria-label') || [...(i.labels || [])].map(raw).join(' ') || i.closest('label')?.textContent || i.placeholder || '').replace(/\s+/g, ' ').trim();
    return l.startsWith(label);
  });

  const p = (type, t, attrs, marks) => ({ type, ...(attrs && { attrs }), content: [{ type: 'text', text: t, ...(marks && { marks }) }] });
  const SCRIPT = [
    p('sceneHeading', 'INT. HARBOUR OFFICE - DAY'),
    p('action', 'SARAH waits by the window. A GUNSHOT rings out. The PHONE RINGS.'),
    p('character', 'SARAH'), p('dialogue', 'I hope he comes back before the tide turns.'),
    p('sceneHeading', 'EXT. DOCKS - NIGHT'),
    p('action', 'TOM and SARAH kiss under the lamp. He finds a DIAMOND RING.'),
    p('character', 'TOM'), p('parenthetical', '(whispering)'), p('dialogue', 'Hurry, Sarah!'),
    p('character', 'SARAH'), p('dialogue', 'Coming!'),
    p('sceneHeading', 'INT. KITCHEN - DAY'),
    p('action', 'Tom cooks. The ALARM blares.'),
    p('character', 'TOM'), p('dialogue', 'Breakfast is ruined.'),
    p('transition', 'CUT TO:'),
    p('sceneHeading', 'EXT. FIRE ESCAPE - NIGHT'),
    p('action', 'They climb down together.'),
    p('character', 'SARAH'), p('dialogue', 'Never look down.'),
  ];
  async function fill(blocks = SCRIPT) {
    const ed = await QA.waitFor(() => QA.editor(), 10000, 'editor');
    ed.commands.setContent({ type: 'doc', content: blocks }, true);
    ed.commands.focus('start');
    await sleep(400);
    return ed;
  }
  /** Keep files the app saves (browser downloads and the apps' own commands). */
  const files = (window.__qaFiles ||= []);
  function captureFiles() {
    if (window.__qaCapture) return;
    window.__qaCapture = true;
    const blobs = new Map(); const make = URL.createObjectURL;
    URL.createObjectURL = (b) => { const u = make.call(URL, b); blobs.set(u, b); return u; };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download && blobs.has(this.href)) { const b = blobs.get(this.href); const name = this.download; b.arrayBuffer().then((a) => files.push({ name, bytes: new Uint8Array(a) })); if (!window.__qaRealDownloads) return; }
      return click.call(this);
    };
    if (!window.__TAURI_INTERNALS__) return;
    // The apps post commands as JSON. Keep each saved file and send a harmless
    // command in its place, so no Save panel or share sheet waits for a person.
    // window.__qaRealSaves = true lets the real ones through.
    let asked = 'file';
    const keep = (a) => files.push({ name: a.filename || asked, bytes: typeof a.contents === 'string' ? new TextEncoder().encode(a.contents) : new Uint8Array(a.contents) });
    const stringify = JSON.stringify;
    JSON.stringify = function (v, ...rest) {
      const cmd = v && typeof v === 'object' && typeof v.cmd === 'string' ? v.cmd : '';
      if (!window.__qaRealSaves && cmd) {
        const harmless = () => stringify({ ...v, cmd: 'plugin:app|version', payload: {} }, ...rest);
        if (cmd === 'plugin:dialog|save') { asked = String(v.payload?.options?.defaultPath || 'file'); return harmless(); }
        if (/^(ios|android)_save_and_share|^save_(text|binary)_to_path$/.test(cmd)) { keep(v.payload); return harmless(); }
      }
      return stringify(v, ...rest);
    };
  }
  /** Run named checks one after another; a failure is recorded, not fatal. */
  async function run(list) {
    const out = [];
    for (const [name, fn] of list) {
      window.__qaNow = name;
      const t0 = Date.now();
      try { const d = await fn(); out.push({ ok: true, name, detail: d ?? '', ms: Date.now() - t0 }); }
      catch (e) { out.push({ ok: false, name, detail: String(e?.message || e), dialog: QA.dialogText().slice(0, 200), toasts: QA.toasts().slice(0, 3) }); }
      await closeDialogs(); await closeMenus();
    }
    return out;
  }
  /** Open System Settings > Accessibility, run fn there, and come back to the script. */
  async function inSettings(fn) {
    await choose('Tools', 'System Settings');
    await sleep(500);
    const tab = [...document.querySelectorAll('.settings-nav button, .settings-nav a, .settings-nav [role=tab], button, [role=tab]')].filter(visible).find((b) => raw(b) === 'Accessibility');
    if (tab) tab.click();
    await QA.waitFor('#a11y-caret-color', 8000);
    try { return await fn(); } finally {
      const back = [...document.querySelectorAll('button, a')].filter(visible).find((b) => /back to|^back$|^←|back$/i.test(text(b)) || /settings-back|page-back/.test(b.className));
      if (back) back.click(); else history.back();
      await QA.waitFor(() => QA.editor() && document.querySelector('.menu-bar [role=menuitem]'), 8000, 'the editor after Settings');
      await sleep(500);
    }
  }
  async function pickOption(trigger, re) {
    if (trigger.tagName === 'SELECT') { const o = [...trigger.options].find((x) => re.test(x.text)); must(o, 'no option ' + re); QA.setValue(trigger, o.value); await sleep(200); return; }
    trigger.click(); await sleep(250);
    const o = [...document.querySelectorAll('[role=option]')].filter(visible).find((x) => re.test(raw(x)));
    must(o, 'no option ' + re); o.click(); await sleep(250);
  }
  /** Switch the open script to a format, answering "Change format to …?". */
  async function format(name) {
    await choose('Format', 'Formatting Template');
    const d = await QA.waitFor(() => QA.dialog());
    const hit = [...d.querySelectorAll('*')].find((e) => visible(e) && !e.children.length && raw(e) === name);
    must(hit, 'no format ' + name);
    hit.click(); await sleep(200);
    const go = button('Apply', d) || button('Switch', d) || button('Re-apply', d);
    must(go, 'no Apply button'); go.click(); await sleep(600);
    const c = QA.dialog();
    if (c && /Change format/.test(raw(c))) { const all = [...c.querySelectorAll('button')].filter(visible); (c.querySelector('.dialog-primary, .dialog-btn-primary') || all[all.length - 1]).click(); await sleep(700); }
    await closeDialogs();
  }
  /** Save the open script through File > Save Script As, into a project of that name. */
  async function saveToProject(name) {
    await choose('File', 'Save Script As').catch(() => choose('File', 'Save to Library As'));
    const d = await QA.waitFor(() => { const x = QA.dialog(); return x && x.querySelector('input') ? x : null; });
    const [project, file] = [...d.querySelectorAll('input')].filter((i) => visible(i) && i.type !== 'radio');
    QA.setValue(project, name); await sleep(200); QA.setValue(file, name + ' script'); await sleep(200);
    d.querySelector('.dialog-primary').click();
    return QA.waitFor(() => /\/project\/[^/]+\/edit\/[^/]+/.test(location.pathname + location.hash) && !QA.dialog() && location.pathname, 20000, 'the saved script: ' + QA.dialogText().slice(0, 200));
  }
  /** Check the saved script in under a message. */
  async function checkpoint(message) {
    await choose('File', 'Versions', 'Check In');
    const d = await QA.waitFor(() => { const x = QA.dialog(); return x && x.querySelector('input') ? x : null; });
    QA.setValue(d.querySelector('input'), message); await sleep(200); d.querySelector('.dialog-primary').click();
    await QA.waitFor(() => !QA.dialog(), 20000, 'the check-in to finish'); await sleep(300);
  }
  function must(cond, msg) { if (!cond) throw new Error(msg); }
  async function saved(fn, timeout = 25000) {
    const n = files.length;
    await fn();
    await QA.waitFor(() => files.length > n, timeout, 'a saved file');
    const f = files[files.length - 1];
    return { name: f.name, size: f.bytes.length, bytes: f.bytes, text: new TextDecoder('utf-8').decode(f.bytes) };
  }
  return { raw, reach, choose, submenu, closeMenus, closeDialogs, button, field, p, SCRIPT, fill, files, captureFiles, saved, hover, run, must, inSettings, pickOption, format, saveToProject, checkpoint };
})());
'lib';
