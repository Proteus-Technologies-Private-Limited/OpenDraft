// From inside a project's script, go back to the project, create a screenplay and fill it.
const project = location.pathname.match(/\/project\/([^/]+)/)?.[1] || window.__qaProject;
if (!project) throw new Error('not inside a project');
window.__qaProject = project;
await QA.go(`/project/${project}`);
await QA.click('button', '+ New Document');
await QA.click('[role=menuitem], li, button', 'ScreenplayFull-format');
await QA.sleep(2500);
