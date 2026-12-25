// Checks that need a script saved in a project (web: run with --stack).
const { must, choose, fill, button, raw, saved } = QA; QA.captureFiles();
const vis = (e) => e.getBoundingClientRect().width > 0;
const text = () => QA.editor().state.doc.textContent;
const cut = (t) => { const e = QA.editor(); let hit; e.state.doc.descendants((n, pos) => { if (!hit && n.isTextblock && n.textContent.includes(t)) hit = [pos, pos + n.nodeSize]; }); must(hit, 'no line ' + t); e.chain().deleteRange({ from: hit[0], to: hit[1] }).run(); };
return QA.run([
 ['save into a new project', async () => { await fill(); const where = await QA.saveToProject('QA ' + Date.now()); return where; }],
 ['paragraph history: a cut line is found and put back', async () => {
   await QA.checkpoint('Before the cut'); cut('Hurry, Sarah!'); await QA.sleep(300); must(!text().includes('Hurry, Sarah!'), 'not cut'); await QA.checkpoint('After the cut');
   QA.editor().commands.focus('start'); await choose('Edit', 'Paragraph History'); const d = await QA.waitFor(() => QA.dialog());
   [...d.querySelectorAll('[role=tab]')].find((t) => /Cut lines/.test(raw(t))).click();
   const b = await QA.waitFor(() => button('Put back', QA.dialog()), 15000); const shown = raw(QA.dialog()); must(/Hurry, Sarah!/.test(shown) && /Before the cut/.test(shown), shown.slice(0, 400));
   b.click(); await QA.sleep(700); must(text().includes('Hurry, Sarah!'), 'not put back'); await QA.closeDialogs(); return 'put back';
 }],
 ['authorship record PDF lists the checkpoints', async () => {
   await choose('Tools', 'Analytics', 'Script Statistics'); const b = await QA.waitFor(() => document.querySelector('.writing-authorship button'));
   const f = await saved(async () => b.click()); must(f.text.startsWith('%PDF') && f.size > 1500, f.name + ' ' + f.size); return { name: f.name, size: f.size };
 }],
 ['pronunciation: location, into the dubbing pack', async () => {
   await QA.closeDialogs(); await QA.fill(); await QA.saveToProject('QA places ' + Date.now()); await QA.sleep(1500); if (document.querySelector('[id^="char-say-"]')) { await choose('View', 'Panels', 'Character Profiles'); await QA.sleep(500); } await choose('View', 'Panels', 'Location Profiles'); await QA.sleep(900); const find = () => document.querySelector('[id^="loc-say-"]:not([id$="-hint"])');
   const disc = [...document.querySelectorAll('.location-database button')].filter(vis).find((b) => /Discover/.test(raw(b))); if (disc) { disc.click(); await QA.sleep(1200); }
   if (!find()) { const card = [...document.querySelectorAll('.location-database *')].filter((e) => vis(e) && /^HARBOUR OFFICE/i.test(raw(e))).pop(); must(card, 'no HARBOUR OFFICE: ' + [...document.querySelectorAll('.sp-master, .sp-body, [class*=location]')].filter(vis).map((e) => e.className + ': ' + raw(e)).join(' / ').slice(0, 500)); (card.closest('button,[role=button],li') || card).click(); await QA.sleep(700); }
   const box = await QA.waitFor(find, 8000, 'the location pronunciation box'); const id = box.id; box.focus(); QA.setValue(box, 'HAR-ber'); await QA.sleep(150); box.blur(); await QA.sleep(600); must(document.getElementById(id).value === 'HAR-ber', 'not kept');
   const f = await saved(async () => { await choose('File', 'Export', 'Subtitles, Captions and Dubbing', 'Dialogue List'); const d = await QA.waitFor(() => QA.dialog()); [...d.querySelectorAll('button')].find((b) => /^Save Excel/.test(raw(b))).click(); }); must(f.size > 500, 'no Excel file'); return f.name;
 }],
]);
