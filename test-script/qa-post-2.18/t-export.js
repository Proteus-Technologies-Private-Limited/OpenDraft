// #346/#351 Export Scripts: formats, reading copy, watermark, presets; then start the export.
await QA.go(`/project/${window.__qaProject}`);
await QA.click('button', 'Export Scripts');
const d = await QA.waitFor(() => QA.dialog());
const box = (label) => [...d.querySelectorAll('input[type=checkbox]')].find((i) => QA.text(i.closest('label') || i).startsWith(label));
const out = {};
QA.setChecked(box('Final Draft'), true);
QA.setChecked(box('OpenDraft'), true);
QA.setChecked(box('Reading copy'), true);
await QA.type([...d.querySelectorAll('input')].filter((i) => i.type === 'text').find((i) => /watermark/i.test(i.getAttribute('aria-label') || i.closest('label')?.textContent || i.placeholder || '')), 'For Acme');
// Save as Preset…
await QA.click([...d.querySelectorAll('button')].find((b) => QA.text(b).startsWith('Save as Preset')));
await QA.sleep(400);
const nameInput = [...document.querySelectorAll('input')].filter(QA.visible).find((i) => !d.contains(i) || /preset/i.test(i.placeholder + (i.getAttribute('aria-label') || '')));
out.presetPrompt = QA.dialogText().slice(0, 200);
if (nameInput) {
  await QA.type(nameInput, 'Acme pack');
  const ok = [...document.querySelectorAll('button')].filter(QA.visible).find((b) => /^(save|ok)$/i.test(QA.text(b)));
  if (ok) await QA.click(ok);
}
await QA.sleep(600);
const d2 = QA.dialog();
out.afterPreset = QA.text(d2).slice(0, 400);
out.presetButtons = [...d2.querySelectorAll('button')].map(QA.text).filter((t) => /acme/i.test(t));
return out;
