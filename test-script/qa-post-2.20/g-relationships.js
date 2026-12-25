// Character relationships stay with their own script when File > New replaces it.
const { must, choose, fill, button, raw, saved } = QA; QA.captureFiles();
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const odraft = async () => JSON.parse((await saved(() => choose('File', 'Export', 'Script File', 'OpenDraft'))).text);
const find = (o, key) => { if (!o || typeof o !== 'object') return undefined; if (key in o) return o[key]; for (const v of Object.values(o)) { const hit = find(v, key); if (hit !== undefined) return hit; } return undefined; };
return QA.run([
 ['add a relationship in script A; it is saved with A', async () => {
   await fill(); await QA.sleep(500); await choose('Tools', 'Production', 'Show Scene Numbers'); await choose('Tools', 'Production', 'Lock Scene Numbers'); await QA.sleep(300); await QA.closeDialogs();
   if (![...document.querySelectorAll('.char-profiles-panel')].some(vis)) await choose('View', 'Panels', 'Character Profiles'); await QA.sleep(900);
   const tab = () => [...document.querySelectorAll('[role=tab]')].filter(vis).find((t) => /^Relationships/.test(raw(t)));
   if (!tab()) { const card = [...document.querySelectorAll('.sp-master *, .sp-body *')].filter(vis).find((e) => !e.children.length && raw(e) === 'SARAH'); must(card, 'no SARAH in the panel'); (card.closest('button,[role=button],li') || card).click(); await QA.sleep(700); }
   (await QA.waitFor(tab, 5000, 'the Relationships tab')).click(); await QA.sleep(400);
   const box = document.querySelector('.char-profile-relationships'); [...box.querySelectorAll('button')].find((b) => /Add/.test(raw(b))).click(); await QA.sleep(300);
   for (const s of [...box.querySelectorAll('.od-select, [role=combobox], select')].slice(0, 1)) await QA.pickOption(s, /TOM/);
   const before = box.querySelectorAll('.char-profile-rel-other').length; const save = [...box.querySelectorAll('button')].filter(vis).find((b) => /^(Add|Save)$/.test(raw(b)) && !b.disabled); must(save, 'no save: ' + [...box.querySelectorAll('button')].map(raw).join('|')); save.click(); await QA.sleep(400);
   must(document.querySelectorAll('.char-profile-rel-other').length > before, 'not added'); const r = find(await odraft(), '_characterRelationships'); must(r?.length === 1, 'not in A\'s file'); return `${r[0].characterA} - ${r[0].characterB}`;
 }],
 ['File > New: no relationship in the new file', async () => {
   await choose('File', 'New Script');
   for (let i = 0; i < 8; i++) { await QA.sleep(500); const d = QA.dialog(); if (!d) break; if (/choose your script formats/.test(raw(d)) && !d.querySelector('input:checked')) { [...d.querySelectorAll('label')].find((l) => /Film Screenplay/.test(raw(l))).click(); await QA.sleep(150); } const b = [...d.querySelectorAll('button')].filter(vis).find((x) => /^(Don.t Save|Discard|Create|OK)$/i.test(raw(x))) || d.querySelector('.dialog-primary, .dialog-btn-primary'); if (!b || b.disabled) break; b.click(); }
   await QA.sleep(500); must(!QA.editor().state.doc.textContent.includes('Never look down'), 'still script A'); await fill([QA.p('sceneHeading', 'INT. SCRIPT B - DAY'), QA.p('character', 'ANA'), QA.p('dialogue', 'Another story.')]);
   const o = await odraft(); const r = find(o, '_characterRelationships'); const numbers = { visible: find(o, '_sceneNumbersVisible'), locked: find(o, '_sceneNumbersLocked') };
   must(!r?.length, 'LEAKED ' + JSON.stringify(r?.map((x) => x.characterA + '-' + x.characterB)) + ' numbers ' + JSON.stringify(numbers)); must(numbers.visible === false && numbers.locked === false, 'NUMBERS LEAKED ' + JSON.stringify(numbers)); return { relationships: 0, sceneNumbers: numbers };
 }],
 ['no uncaught errors', async () => { must(!QA.errors.length, QA.errors.join(' | ')); }],
]);
