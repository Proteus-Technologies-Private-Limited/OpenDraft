// #354 Rename Across Scripts: SARAH -> Sam Reed (character), then HARBOUR OFFICE -> DOCK OFFICE (location).
const project = window.__qaProject;
await QA.go(`/project/${project}`);
const out = {};
async function renameOnce(kind, from, to) {
  await QA.click('button', 'Rename Across Scripts');
  const d = await QA.waitFor(() => document.querySelector('.project-rename-dialog'));
  await QA.waitFor(() => d.querySelector('.project-rename-kind'), 15000, 'scripts read');
  await QA.click([...d.querySelectorAll('.project-rename-kind label')].find((l) => QA.text(l).toLowerCase().includes(kind)).querySelector('input'));
  const offered = [...d.querySelectorAll('#project-rename-names option')].map((o) => o.value);
  QA.setValue(d.querySelector('#project-rename-from'), from);
  QA.setValue(d.querySelector('#project-rename-to'), to);
  await QA.sleep(500);
  const summary = QA.text(d.querySelector('.project-rename-summary'));
  const scripts = [...d.querySelectorAll('.project-rename-script')].map(QA.text);
  const notes = [...d.querySelectorAll('.project-rename-note, .project-rename-script-note')].map(QA.text);
  await QA.click(d.querySelector('.dialog-primary'));
  await QA.sleep(3000);
  return { offered, summary, scripts, notes, toasts: QA.toasts(), stillOpen: !!document.querySelector('.project-rename-dialog') };
}
out.character = await renameOnce('character', 'SARAH', 'Sam Reed');
out.location = await renameOnce('location', 'HARBOUR OFFICE', 'DOCK OFFICE');
return out;
