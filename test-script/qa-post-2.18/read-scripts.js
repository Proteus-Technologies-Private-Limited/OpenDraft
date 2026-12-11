// Open each script of the project and return its text, block by block.
const project = window.__qaProject;
await QA.go(`/project/${project}`);
await QA.click('[role=tab], .project-tab, button', 'Scripts', true);
const rows = () => [...document.querySelectorAll('.project-script-item')].filter((r) => /Episode \d/.test(QA.text(r)));
const titles = [...new Set(rows().map((r) => QA.text(r).match(/Episode \d/)[0]))].sort();
const out = {};
for (const title of titles) {
  await QA.go(`/project/${project}`);
  await QA.click('[role=tab], .project-tab, button', 'Scripts', true);
  const row = await QA.waitFor(() => rows().find((r) => QA.text(r).includes(title)));
  const target = row.querySelector('.project-script-title') || row;
  await QA.click(target);
  await QA.sleep(2500);
  const ed = await QA.waitFor(() => QA.editor());
  await QA.waitFor(() => ed.state.doc.textContent.includes('Episode'), 8000, 'content');
  const blocks = [];
  ed.state.doc.forEach((n) => blocks.push(`${n.type.name}: ${n.textContent}${n.marks?.length ? '' : ''}`));
  out[title] = blocks;
}
return out;
