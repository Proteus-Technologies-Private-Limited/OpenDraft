// #590: a saved scene filter stays with its own script when File > New replaces it.
const { must, choose, fill, button, raw, saved } = QA; QA.captureFiles();
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const chips = () => [...document.querySelectorAll('.saved-scene-filter-name')].map(raw);
const odraft = async () => JSON.parse((await saved(() => choose('File', 'Export', 'Script File', 'OpenDraft'))).text);
const find = (o, key) => { if (!o || typeof o !== 'object') return undefined; if (key in o) return o[key]; for (const v of Object.values(o)) { const hit = find(v, key); if (hit !== undefined) return hit; } return undefined; };
return QA.run([
 ['save a filter in script A; it is saved with A', async () => {
   await fill(); await QA.sleep(600);
   const funnel = () => [...document.querySelectorAll('.scene-filter-btn:not(.scene-heading-font-btn)')].filter(vis).pop();
   if (!funnel()) await choose('View', 'Panels', 'Navigator');
   (await QA.waitFor(funnel, 6000, 'the filter button')).click(); await QA.sleep(300);
   const time = [...document.querySelectorAll('.scene-filters .scene-filter-row')][1].querySelector('.scene-filter-select');
   await QA.pickOption(time, /NIGHT/i); await QA.sleep(300);
   button('Save Filter', document).click(); const name = await QA.waitFor('.saved-scene-filter-new input'); await QA.type(name, 'Nights in A'); await QA.sleep(100);
   button('Save', document.querySelector('.saved-scene-filter-new')).click(); await QA.sleep(300);
   must(chips().includes('Nights in A'), 'not listed: ' + chips()); const f = find(await odraft(), '_sceneFilters'); must(f?.length === 1, 'not in A\'s file'); return f[0].name;
 }],
 ['File > New: the filter is gone from the panel and from the new file', async () => {
   const seen = []; await choose('File', 'New Script');
   for (let i = 0; i < 8; i++) { await QA.sleep(500); const d = QA.dialog(); if (!d) break; seen.push(raw(d).slice(0, 60)); if (/choose your script formats/.test(raw(d)) && !d.querySelector('input:checked')) { [...d.querySelectorAll('label')].find((l) => /Film Screenplay/.test(raw(l))).click(); await QA.sleep(150); } const b = [...d.querySelectorAll('button')].filter(vis).find((x) => /^(Don.t Save|Discard|Discard Changes|Create|Start Writing|OK)$/i.test(raw(x))) || d.querySelector('.dialog-primary, .dialog-btn-primary'); if (!b || b.disabled) { seen.push('STUCK: ' + [...d.querySelectorAll('button')].filter(vis).map(raw).join('|')); break; } b.click(); }
   await QA.sleep(500); must(!QA.editor().state.doc.textContent.includes('Never look down'), 'still script A: ' + seen.join(' / ').slice(-500));
   const listed = chips(); await fill([QA.p('sceneHeading', 'INT. SCRIPT B - DAY'), QA.p('action', 'Another story.')]); const f = find(await odraft(), '_sceneFilters');
   must(!listed.length && !f, `LEAKED panel=${JSON.stringify(listed)} file=${JSON.stringify(f?.map((x) => x.name))}`); return { dialogs: seen, inFile: f ?? 'none' };
 }],
 ['no uncaught errors', async () => { must(!QA.errors.length, QA.errors.join(' | ')); }],
]);
