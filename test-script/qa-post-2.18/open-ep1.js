// Open "Episode 1" of the QA project in the editor.
for (let i = 0; i < 3 && QA.dialog(); i++) { const c = [...QA.dialog().querySelectorAll("button")].find((b) => /^(close|cancel)$/i.test(QA.text(b))); if (c) await QA.click(c); else break; }
await QA.go(`/project/${window.__qaProject}`);
await QA.click('[role=tab], .project-tab, button', 'Scripts', true);
const row = await QA.waitFor(() => [...document.querySelectorAll('.project-script-item')].find((r) => QA.text(r).includes('Episode 1')));
await QA.click(row.querySelector('.project-script-title') || row);
await QA.waitFor(() => QA.editor()?.state.doc.textContent.includes('Episode 1'), 10000, 'Episode 1 in the editor');
await QA.sleep(800);
