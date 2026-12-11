// Put a known episode into the open editor and wait for it to save.
// Set window.__qaEpisode = 1 | 2 | 3 before running.
const n = window.__qaEpisode || 1;
const p = (type, t) => ({ type, content: [{ type: 'text', text: t }] });
const blocks = [
  p('sceneHeading', n === 3 ? 'INT. KITCHEN - DAY' : 'INT. HARBOUR OFFICE - DAY'),
  p('action', `Episode ${n}. SARAH waits by the window. The Harbour Office is empty.`),
  p('character', n === 2 ? "SARAH (CONT'D)" : 'SARAH (V.O.)'),
  p('dialogue', 'I hope he comes.'),
  p('sceneHeading', 'EXT. DOCKS - NIGHT'),
  p('action', 'SARAH and TOM run along the water.'),
  p('character', 'TOM'),
  p('dialogue', 'Hurry, Sarah!'),
];
if (n !== 3) blocks.push(p('character', 'SARAH'), p('dialogue', 'Coming!'));
const ed = await QA.waitFor(() => QA.editor(), 10000, 'editor');
ed.commands.setContent({ type: 'doc', content: blocks }, true);
await QA.sleep(500);
if (ed.state.doc.childCount !== blocks.length) throw new Error(`content not set: ${ed.state.doc.childCount} blocks`);
// Save now (Ctrl/Cmd+S), then give autosave a moment either way.
for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
  ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', bubbles: true, cancelable: true, ...mod }));
}
await QA.sleep(800);
// A script not yet saved asks for its name and project.
const save = QA.dialog();
if (save && /Save Screenplay/.test(QA.text(save))) {
  const name = [...save.querySelectorAll('input')].find((i) => i.placeholder === 'First Draft');
  QA.setValue(name, `Episode ${n}`);
  await QA.click(save.querySelector('.dialog-primary'));
}
await QA.sleep(3000);
return {
  episode: n,
  blocks: ed.state.doc.childCount,
  status: [...document.querySelectorAll('[class*=save-status], [class*=saveStatus], [class*=status-bar] *')].map(QA.text).filter((t) => /sav/i.test(t)).slice(0, 3),
  dialog: QA.dialogText().slice(0, 200),
  toasts: QA.toasts(),
};
