const { must, choose, fill, button, p, raw, saved } = QA; QA.captureFiles();
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const dayKey = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
return QA.run([
 ['writing stats: totals follow the chosen dates', async () => {
   await fill(); await choose('Tools', 'Analytics', 'Script Statistics');
   const box = await QA.waitFor(() => document.querySelector('.writing-range')); const totals = () => raw(box.querySelector('.writing-range-totals'));
   const week = totals(); must(/Words: .*Pages: .*Days: /.test(week), week);
   await QA.pickOption(box.querySelector('.writing-range-preset [role=combobox], .writing-range-preset button, button.writing-range-preset, .writing-range-preset'), /Custom range/);
   const [from, to] = await QA.waitFor(() => { const i = box.querySelectorAll('input[type=date]'); return i.length === 2 ? i : null; });
   QA.setValue(from, dayKey(9)); await QA.sleep(150); QA.setValue(to, dayKey(0)); await QA.sleep(300);
   must(/Days: 10\b/.test(totals()), totals()); return { week, custom: totals() };
 }],
 ['authorship record asks for a saved script first', async () => {
   if (!document.querySelector('.writing-authorship')) await choose('Tools', 'Analytics', 'Script Statistics');
   (await QA.waitFor(() => document.querySelector('.writing-authorship button'))).click(); await QA.waitFor(() => QA.toasts().some((t) => /Save your script to a project first/.test(t)), 8000, 'the message'); return 'told to save first';
 }],
 ['revision colour order: standard, then classic', async () => {
   await fill(); const next = async () => { const all = (await QA.submenu('Tools', 'Production')).join('|'); await QA.closeMenus(); return all; };
   await choose('Tools', 'Production', 'Revision Settings'); let d = await QA.waitFor(() => QA.dialog());
   const sel = d.querySelector('select.od-select'); must(sel, 'no order control'); const options = [...sel.options].map((o) => o.text); const started = sel.value;
   const label = () => [...QA.dialog().querySelectorAll('input')].map((i) => i.getAttribute('aria-label') || '').join('|');
   QA.setValue(sel, 'classic'); await QA.sleep(200); const classic = label(); QA.setValue(QA.dialog().querySelector('select.od-select'), 'standard'); await QA.sleep(200); const standard = label();
   must(/Tan/.test(standard) && /Double White/i.test(standard) && !/Double White/i.test(classic) && /2nd|Second/i.test(classic), JSON.stringify({ classic, standard }));
   button('Save', QA.dialog()).click(); await QA.sleep(400); await next(); return { started, options };
 }],
 ['Musical Numbers report lists songs and singers', async () => {
   await QA.format('Musical');
   await fill([p('newAct', 'ACT I'), p('sceneHeading', 'SCENE 1'), { type: 'customElement', attrs: { customTypeId: 'songTitle', customLabel: 'Song Title' }, content: [{ type: 'text', text: 'The Tide Song' }] }, p('character', 'SARAH'), p('lyrics', 'Come back to the harbour'), p('character', 'TOM'), p('lyrics', 'Before the tide goes out')]);
   await choose('Tools', 'Analytics', 'Reports'); const d = await QA.waitFor(() => { const x = QA.dialog(); return x && button('Export CSV', x) ? x : null; });
   let b = [...d.querySelectorAll('button,[role=tab],[role=option],li')].find((x) => raw(x).startsWith('Musical Numbers'));
   if (!b) { d.querySelector('[role=combobox],select').click(); await QA.sleep(300); b = [...document.querySelectorAll('[role=option]')].find((x) => /Musical Numbers/.test(raw(x))); }
   must(b, 'not listed'); b.click(); await QA.sleep(500); const t = raw(QA.dialog()); must(/The Tide Song/i.test(t) && /SARAH, TOM/.test(t), t.slice(0, 500));
   const f = await saved(async () => button('Export CSV', QA.dialog()).click()); must(/Tide Song/i.test(f.text), f.text.slice(0, 200)); return f.text.split('\n')[1];
 }],
 ['Book Details: ONIX and JSON-LD for a manuscript', async () => {
   await QA.format('Manuscript'); await fill([p('action', 'Chapter One'), p('action', 'The harbour was quiet that morning.')]);
   await choose('File', 'Export', 'Book', 'Book Details'); const d = await QA.waitFor(() => QA.dialog());
   const j = await saved(async () => [...d.querySelectorAll('button')].find((b) => /JSON-LD/.test(raw(b))).click()); const o = JSON.parse(j.text); must(/schema\.org/.test(j.text), j.text.slice(0, 200));
   [...QA.dialog().querySelectorAll('button')].find((b) => /ONIX/.test(raw(b))).click(); await QA.sleep(700); const said = [...document.querySelectorAll('.dialog-error,[role=alert]')].map(raw).join(' | ');
   return { json: o['@type'], onixWithoutIsbn: said || 'saved' };
 }],
 ['Typical lengths are offered in Edit Document Format', async () => {
   await QA.closeDialogs(); await QA.format('Film Screenplay'); await choose('Format', 'Formatting Template'); const d = await QA.waitFor(() => QA.dialog());
   const row = [...d.querySelectorAll('.template-select-item')].find((r) => raw(r).includes('Film Screenplay')); must(row, 'no Film Screenplay row'); button('Duplicate', row).click(); await QA.sleep(900);
   const edit = [...d.querySelectorAll('button')].filter(vis).find((b) => /^Edit/.test(raw(b))); must(edit, [...d.querySelectorAll('button')].map((b) => raw(b) || b.title).join('|').slice(0, 400));
   edit.click(); await QA.sleep(700); const box = QA.dialog(); const check = [...box.querySelectorAll('label')].find((l) => /Check the script.s length/.test(raw(l))); must(check, raw(box).slice(0, 300));
   const cb = check.querySelector('input') || check.parentElement.querySelector('input[type=checkbox]'); if (!cb.checked) cb.click(); await QA.sleep(200);
   const trig = [...box.querySelectorAll('[aria-label="Typical lengths"]')].filter(vis)[0]; must(trig, 'no Typical lengths'); await QA.pickOption(trig, /One-hour network/);
   const v = ['Minimum pages', 'Maximum pages'].map((l) => box.querySelector(`[aria-label="${l}"]`).value); must(v.join() === '52,60' && /45 to 75/.test(raw(box)), v.join()); return v;
 }],
 ['pronunciation: character, into the dubbing pack', async () => {
   await QA.closeDialogs(); await fill(); await QA.sleep(500);
   if (![...document.querySelectorAll('.char-profiles-panel')].some(vis)) await choose('View', 'Panels', 'Character Profiles'); await QA.sleep(900); const id = 'char-say-SARAH';
   if (!document.getElementById(id)) { const card = [...document.querySelectorAll('.sp-master *, .sp-body *')].filter(vis).find((e) => !e.children.length && raw(e) === 'SARAH'); must(card, 'no SARAH in the panel: ' + raw(document.querySelector('.sp-master') || document.body).slice(0, 200)); (card.closest('button,[role=button],li') || card).click(); await QA.sleep(700); const voice = [...document.querySelectorAll('[role=tab]')].filter(vis).find((t) => /^Voice/.test(raw(t))); must(voice, 'no Voice tab: ' + [...document.querySelectorAll('[role=tab]')].filter(vis).map(raw).join('|')); voice.click(); await QA.sleep(400); }
   const box = await QA.waitFor(() => document.getElementById('char-say-SARAH')); box.focus(); QA.setValue(box, 'SAIR-uh'); await QA.sleep(150); box.blur(); await QA.sleep(500);
   must(document.getElementById('char-say-SARAH').value === 'SAIR-uh', 'not kept'); const hint = raw(document.getElementById('char-say-SARAH-hint'));
   const f = await saved(async () => { await choose('File', 'Export', 'Subtitles, Captions and Dubbing', 'Dialogue List'); const d = await QA.waitFor(() => QA.dialog()); window.__qaDub = raw(d).slice(0, 900); const x = [...d.querySelectorAll('button')].find((b) => /^Save Excel/.test(raw(b))); must(x, window.__qaDub); x.click(); });
   must(f.size > 500, 'no Excel file'); return { shownInPack: /SAIR-uh/.test(window.__qaDub), hint, file: f.name };
 }],
]);
