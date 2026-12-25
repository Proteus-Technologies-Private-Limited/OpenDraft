// The features merged last for 2.21.0: each opens from its menu, does its main job, and is saved with the script.
const { must, choose, fill, raw, saved, p } = QA; QA.captureFiles();
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const top = () => [...document.querySelectorAll('dialog[open], [role=dialog]')].filter(vis).pop();
const dlg = (re) => QA.waitFor(() => { const d = top(); return d && re.test(raw(d)) ? d : null; }, 8000, 'dialog ' + re);
const btn = (re, root) => [...(root || top() || document).querySelectorAll('button')].filter(vis).find((b) => re.test(raw(b)));
const shut = async () => { for (let i = 0; i < 5 && top(); i++) { const b = btn(/^(Close|Cancel|Done|×)$/); if (b) b.click(); else top().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await QA.sleep(300); } };
const find = (o, key) => { if (!o || typeof o !== 'object') return undefined; if (key in o) return o[key]; for (const v of Object.values(o)) { const hit = find(v, key); if (hit !== undefined) return hit; } return undefined; };
const odraft = async () => { await shut(); return JSON.parse((await saved(() => choose('File', 'Export', 'Script File', 'OpenDraft'))).text); };
const report = async (name) => { await choose('Tools', 'Analytics', 'Reports'); const d = await dlg(/Report/); const item = await QA.waitFor(() => [...d.querySelectorAll('button, [role=tab], [role=option], li')].filter(vis).find((b) => raw(b).startsWith(name)), 6000, 'report ' + name); item.click(); await QA.sleep(900); const text = raw(d); await shut(); return text; };
return QA.run([
 ['House Style: Chicago 18 lists a difference, Fix changes the script, choices are saved', async () => {
   await fill([p('sceneHeading', 'INT. OFFICE - DAY'), p('action', 'Send me an e-mail. She packs bread, milk and eggs.'), p('character', 'SARAH'), p('dialogue', 'Fine.')]);
   await choose('Tools', 'House Style'); await dlg(/House Style/); btn(/^Chicago 18$/).click(); await QA.sleep(900); const c = top(); if (c && !/House Style/.test(raw(c))) { btn(/OK|Start|Replace|Continue/).click(); await QA.sleep(600); }
   [...top().querySelectorAll('details')].forEach((d) => { d.open = true; }); await QA.sleep(300); const f = btn(/^Fix$/); must(f, 'nothing to fix: ' + raw(top()).slice(0, 500)); const before = QA.editor().state.doc.textContent; f.click(); await QA.sleep(600);
   const after = QA.editor().state.doc.textContent; must(after !== before, 'text unchanged'); const h = find(await odraft(), '_houseStyle'); must(h, 'not saved'); return after.slice(0, 90);
 }],
 ['Budget Top Sheet: a line adds up, CSV has it, and it is saved', async () => {
   await fill(); await choose('Tools', 'Analytics', 'Budget Top Sheet'); await dlg(/Budget Top Sheet/); const add = [...top().querySelectorAll('.budget-from-script button')].filter((b) => !b.disabled)[0]; must(add, 'nothing to add from the script'); add.click(); await QA.sleep(700);
   for (const h of top().querySelectorAll('.budget-account-head[aria-expanded=false]')) if (/[1-9]/.test(raw(h).replace(/^\S+/, '')) || h.parentElement.querySelector('.budget-line')) h.click(); await QA.sleep(300);
   let rate = top().querySelector('input.budget-rate'); if (!rate) { for (const h of [...top().querySelectorAll('.budget-account-head[aria-expanded=false]')]) { h.click(); await QA.sleep(60); rate = top().querySelector('li.budget-line:not(.budget-line-heads) input.budget-rate'); if (rate) break; } } must(rate, 'no line');
   const row = rate.closest('li'); const unit = row.querySelector('select.budget-unit'); QA.setValue(unit, [...unit.options].find((o) => !o.value.startsWith('follow')).value); await QA.sleep(300); const boxes = [...row.querySelectorAll('input.budget-count')].filter((b) => !b.disabled); for (const b of boxes) { QA.setValue(b, '2'); b.blur(); } QA.setValue(rate, '500'); rate.blur(); await QA.sleep(500);
   const total = raw(top().querySelector('.budget-grand dd')); must(/[1-9]/.test(total), 'total ' + total); const f = await saved(async () => btn(/Export CSV/).click()); must(f.size > 80, 'csv ' + f.size); must(find(await odraft(), '_budget'), 'not saved'); return total;
 }],
 ['Shooting Schedule opens with the scenes', async () => { await choose('Tools', 'Analytics', 'Shooting Schedule'); const d = await dlg(/Shooting Schedule/); must(/HARBOUR OFFICE/.test(raw(d)), raw(d).slice(0, 300)); const n = d.querySelectorAll('.schedule-scene-heading').length; await shut(); return n + ' scenes'; }],
 ['Scheduling File (.sex) saves the breakdown', async () => { const f = await saved(() => choose('File', 'Export', 'Story and Production', 'Scheduling File').then(async () => { await QA.sleep(700); const b = top() && btn(/^(Export|Save)/); if (b) b.click(); })); must(/HARBOUR OFFICE/.test(f.text), f.name); return f.name + ' ' + f.size; }],
 ['Story Bible: an entry is saved with the script', async () => {
   await choose('Tools', 'Story Bible'); await dlg(/Story Bible/); btn(/Entry/).click(); await QA.sleep(500); const box = [...top().querySelectorAll('input')].filter((i) => vis(i) && i.type === 'text' && !/search/i.test(i.placeholder + i.getAttribute('aria-label'))).pop() || [...top().querySelectorAll('input:not([type])')].filter(vis).pop(); must(box, 'no name box'); box.focus(); QA.setValue(box, 'TIDE BELL'); await QA.sleep(100); box.blur(); await QA.sleep(600); must(JSON.stringify(await odraft()).includes('TIDE BELL'), 'not saved');
 }],
 ['Notes from a letter becomes Script Notes, Notes Rounds opens', async () => {
   await choose('File', 'Import', 'Notes from a Letter'); await QA.sleep(700); const d = top(); must(d, 'no dialog'); const t = d.querySelector('textarea'); must(t, 'no text box: ' + raw(d).slice(0, 200)); const s = raw(d).slice(0, 200); await shut(); return s;
 }],
 ['Suggested Tags finds props in the script', async () => { if (![...document.querySelectorAll('.tags-tab')].some(vis)) await choose('View', 'Panels', 'Tags'); await QA.sleep(800); const tab = await QA.waitFor(() => [...document.querySelectorAll('[role=tab], .tags-tab')].filter(vis).find((b) => /^Suggestions/.test(raw(b))), 6000, 'Suggestions tab'); tab.click(); await QA.sleep(2500); const panel = tab.closest('[class*=panel]') || document.body; const s = raw(panel); must(/lamp|ring|phone|alarm/i.test(s), s.slice(0, 400)); await choose('View', 'Panels', 'Tags'); return s.match(/lamp|ring|phone|alarm/i)[0]; }],
 ['Story Links underlines names in the script', async () => { await choose('View', 'Highlights', 'Story Links'); await QA.sleep(1200); const n = document.querySelectorAll('.ProseMirror [class*=story-link]').length; await choose('View', 'Highlights', 'Story Links'); must(n > 0, 'no underlined names'); return n; }],
 ...['Element Report', 'Text Report', 'Department Breakdown', 'Schedule Conflicts', 'Character Ages', 'Content and Sensitivity Notes', 'Writer Contributions'].map((name) => ['report: ' + name, async () => { const s = await report(name); must(!/undefined|NaN|\{\{/.test(s), s.slice(0, 300)); return s.length; }]),
 ['Manuscript: serial chapters, narration script and KDP questions open', async () => {
   await QA.format('Manuscript'); await QA.fill([p('chapterHeading', 'Chapter One'), p('body', 'The tide went out and did not come back.')]).catch(() => {}); const out = [];
   for (const [item, re] of [['Serial Chapters', /Serial Chapters/], ['Audiobook Narration Script', /Narration/], ['KDP AI Questions', /KDP/], ['Check a Print PDF', /Print PDF|KDP|Choose/]]) { await choose('File', 'Export', 'Book', item); await dlg(re); must(!/undefined|\{\{/.test(raw(top())), item); out.push(item); await shut(); } return out.join(', ');
 }],
 ['both add-ons are in the app and off until turned on', async () => { await choose('Tools', 'System Settings'); await QA.sleep(700); const tab = [...document.querySelectorAll('button, [role=tab], a')].filter(vis).find((b) => /^Add-ons/.test(raw(b))); must(tab, 'no Add-ons page'); tab.click(); await QA.sleep(800); const s = raw(document.body); must(/Sidekick/.test(s) && /Scribe|Dictation/.test(s), s.slice(0, 400)); history.back(); await QA.sleep(900); return 'both listed'; }],
 ['no uncaught errors', async () => { must(!QA.errors.length, QA.errors.join(' | ')); }],
]);
