// Open the script titled window.__qaTitle and return its blocks and format.
await QA.go(`/project/${window.__qaProject}`);
await QA.click('[role=tab], .project-tab, button', 'Scripts', true);
const row = await QA.waitFor(() => [...document.querySelectorAll('.project-script-item')].find((r) => QA.text(r.querySelector('.project-script-title')) === window.__qaTitle));
await QA.click(row.querySelector('.project-script-title'));
const ed = await QA.waitFor(() => QA.editor());
await QA.sleep(2500);
const blocks = [];
ed.state.doc.forEach((n) => blocks.push(`${n.type.name}: ${n.textContent.slice(0, 60)}`));
await QA.click('.menu-bar button, .menu-bar [role=menuitem]', 'Format', true);
const template = [...document.querySelectorAll('.menu-dropdown [role=menuitem]')].map(QA.text).find((t) => /Formatting Template/.test(t));
document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
return { title: window.__qaTitle, template, count: blocks.length, blocks: blocks.slice(0, 12) };
