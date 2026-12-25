// Scene numbering stays with its own script when File > New or File > Open replaces it (web: run with --stack).
const { must, choose, fill, raw, saved } = QA; QA.captureFiles();
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const find = (o, key) => { if (!o || typeof o !== 'object') return undefined; if (key in o) return o[key]; for (const v of Object.values(o)) { const hit = find(v, key); if (hit !== undefined) return hit; } return undefined; };
const numbering = (o) => ({ visible: find(o, '_sceneNumbersVisible'), locked: find(o, '_sceneNumbersLocked') });
const current = async () => { await QA.closeDialogs(); return numbering(JSON.parse((await saved(() => choose('File', 'Export', 'Script File', 'OpenDraft'))).text)); };
const app = !!window.__TAURI_INTERNALS__; // the apps have no /api: reopen the script instead
const stored = async (path, has = '') => { if (app) return current(); const [, p, s] = path.match(/project\/([^/]+)\/edit\/([^/?]+)/); const auth = JSON.parse(localStorage.getItem('opendraft:collabAuth')); const token = auth.accessToken || auth.token || find(auth, 'accessToken'); must(token, 'no token: ' + Object.keys(auth)); const r = await fetch(`/api/projects/${p}/scripts/${s}`, { headers: { Authorization: 'Bearer ' + token } }); must(r.ok, 'read ' + r.status); const j = await r.json(); must(JSON.stringify(j).includes(has), 'edit not stored yet'); return numbering(j); };
const line = (t) => [QA.p('sceneHeading', `INT. ${t} - DAY`), QA.p('action', `${t} only.`)];
const newScript = async () => {
  await choose('File', 'New Script');
  for (let i = 0; i < 8; i++) { await QA.sleep(500); const d = QA.dialog(); if (!d) break; if (/choose your script formats/.test(raw(d)) && !d.querySelector('input:checked')) { [...d.querySelectorAll('label')].find((l) => /Film Screenplay/.test(raw(l))).click(); await QA.sleep(150); } const b = [...d.querySelectorAll('button')].filter(vis).find((x) => /^(Don.t Save|Discard|Create|OK)$/i.test(raw(x))) || d.querySelector('.dialog-primary, .dialog-btn-primary'); if (!b || b.disabled) break; b.click(); }
  await QA.sleep(500);
};
const open = async (name, marker) => {
  await QA.closeDialogs(); await choose('File', 'Open Script');
  const item = await QA.waitFor(() => [...document.querySelectorAll('.open-project-item')].find((b) => raw(b).includes(name + ' script')), 15000, name + ' in the Open dialog');
  item.click(); await QA.waitFor(() => QA.editor().state.doc.textContent.includes(marker), 15000, name + ' to open'); await QA.sleep(1200);
};
const id = Date.now(); const A = 'Locked ' + id, B = 'Plain ' + id; let pathB;
const plain = (n) => n.visible === false && n.locked === false; const locked = (n) => n.visible === true && n.locked === true;
return QA.run([
 ['save script B without scene numbers', async () => { await fill(line('PLAINROOM')); pathB = await QA.saveToProject(B); await QA.sleep(800); const n = await current(); must(plain(n), JSON.stringify(n)); return n; }],
 ['save script A with locked scene numbers', async () => { await newScript(); await fill(line('LOCKEDROOM')); await choose('Tools', 'Production', 'Show Scene Numbers'); await choose('Tools', 'Production', 'Lock Scene Numbers'); await QA.sleep(300); await QA.closeDialogs(); const p = await QA.saveToProject(A); await QA.sleep(800); const n = await stored(p); must(locked(n), JSON.stringify(n)); return n; }],
 ['File > Open B: it has no scene numbers, on screen or once saved', async () => { await open(B, 'PLAINROOM'); const n = await current(); QA.editor().commands.insertContentAt(QA.editor().state.doc.content.size - 1, ' Edited.'); await QA.sleep(300); const mac = /Mac|iP/.test(navigator.platform); QA.editor().view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true })); await QA.sleep(3000); must(!QA.dialog(), 'dialog: ' + QA.dialogText().slice(0, 100)); const s = await stored(pathB, 'Edited.'); must(plain(n) && plain(s), 'LEAKED open ' + JSON.stringify(n) + ' stored ' + JSON.stringify(s)); return { open: n, stored: s }; }],
 ['File > Open A: its locked scene numbers are back', async () => { await open(A, 'LOCKEDROOM'); const n = await current(); must(locked(n), 'LOST ' + JSON.stringify(n)); return n; }],
 ['File > Open B again: still no scene numbers in its saved copy', async () => { await open(B, 'PLAINROOM'); must(QA.editor().state.doc.textContent.includes('Edited.'), 'the edit was not saved'); const n = await current(); must(plain(n), 'LEAKED ' + JSON.stringify(n)); await open(A, 'LOCKEDROOM'); return n; }],
 ['File > New after A: no scene numbers', async () => { await newScript(); await fill(line('NEWROOM')); const n = await current(); must(plain(n), 'LEAKED ' + JSON.stringify(n)); return n; }],
 ['no uncaught errors', async () => { must(!QA.errors.length, QA.errors.join(' | ')); }],
]);
