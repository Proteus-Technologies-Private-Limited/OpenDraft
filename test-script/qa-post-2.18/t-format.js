// Change the open script's format to window.__qaFormat (default 1-Hour TV Drama),
// read the preview, apply with act breaks, then Undo from the toast.
const want = window.__qaFormat || '1-Hour TV Drama';
const out = {};
const ed = await QA.waitFor(() => QA.editor());
const before = ed.state.doc.childCount;
await QA.menu('Format');
await QA.click('.menu-dropdown [role=menuitem]', 'Formatting Template');
await QA.sleep(800);
const card = await QA.waitFor(() => [...document.querySelectorAll('.template-select-item')].find((c) => QA.text(c).includes(want)));
await QA.click(card);
const apply = [...QA.dialog().querySelectorAll('button')].find((b) => /^(Apply|Use|Change)/.test(QA.text(b)) && !b.disabled);
if (apply) await QA.click(apply);
await QA.sleep(1000);
out.preview = QA.dialogText().slice(0, 500);
const actsToggle = [...QA.dialog().querySelectorAll('label')].find((l) => /Add act breaks/.test(QA.text(l)))?.querySelector('input');
if (actsToggle) QA.setChecked(actsToggle, true);
await QA.click([...QA.dialog().querySelectorAll('button')].find((b) => QA.text(b) === 'Change Format'));
await QA.sleep(1500);
const blocks = [];
ed.state.doc.forEach((n) => blocks.push(`${n.type.name}: ${n.textContent.slice(0, 30)}`));
out.after = { count: ed.state.doc.childCount, acts: blocks.filter((b) => /ACT/.test(b)) };
out.toast = QA.toasts().concat([...document.querySelectorAll('.a11y-only')].map(QA.text)).filter((t) => /Format changed/.test(t))[0] || null;
const undo = [...document.querySelectorAll('button')].filter(QA.visible).find((b) => QA.text(b) === 'Undo');
if (undo) { await QA.click(undo); await QA.sleep(1200); }
out.afterUndo = { undoFound: !!undo, count: ed.state.doc.childCount, restored: ed.state.doc.childCount === before };
return out;
