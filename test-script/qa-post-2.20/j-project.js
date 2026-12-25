// Newest features that need a script saved in a project (web: run with --stack).
const { must, choose, fill, raw, p } = QA; QA.captureFiles();
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const top = () => [...document.querySelectorAll('dialog[open], [role=dialog]')].filter(vis).pop();
const btn = (re, root) => [...(root || top() || document).querySelectorAll('button')].filter(vis).find((b) => re.test(raw(b)));
return QA.run([
 ['Idea Inbox: an idea is kept with the project, over the script', async () => {
   await fill(); await QA.saveToProject('QA ideas ' + Date.now()); await QA.sleep(800); await choose('Tools', 'Idea Inbox'); const d = await QA.waitFor(() => top() && top().querySelector('.idea-inbox') && top());
   QA.setValue(d.querySelector('.idea-new textarea'), 'The bell rings by itself'); await QA.sleep(200); d.querySelector('.idea-add').click(); await QA.waitFor(() => [...top().querySelectorAll('.idea-text')].some((e) => (e.value || e.textContent).includes('The bell rings')), 8000, 'the idea in the list');
   btn(/^(Close|Done)$/).click(); await QA.sleep(500); await choose('Tools', 'Idea Inbox'); await QA.waitFor(() => top() && [...top().querySelectorAll('.idea-text')].some((e) => (e.value || e.textContent).includes('The bell rings')), 8000, 'the idea after reopening');
 }],
 ['notes from a letter are added to the scene and listed in Notes Rounds', async () => {
   await choose('File', 'Import', 'Notes from a Letter'); const d = await QA.waitFor(() => top() && top().querySelector('#notes-rounds-letter') && top());
   QA.setValue(d.querySelector('#notes-rounds-round'), 'Round 1'); QA.setValue(d.querySelector('#notes-rounds-from'), 'Producer'); QA.setValue(d.querySelector('#notes-rounds-letter'), '- Scene 2: the kiss comes too early.\n- The ending needs a clearer choice.'); await QA.sleep(900);
   const add = d.querySelector('.dialog-primary'); must(!add.disabled, 'Add is off: ' + raw(d).slice(0, 300)); add.click(); await QA.waitFor(() => /kiss comes too early/.test([...document.querySelectorAll('[role=dialog], .script-notes, [class*=notes]')].map(raw).join(' ')), 8000, 'the notes'); return 'added';
 }],
 ['Drafts window opens on a saved script', async () => { await choose('File', 'Versions', 'Drafts'); await QA.waitFor(() => top() && /New Draft/.test(raw(top()))); }],
 ['no uncaught errors', async () => { must(!QA.errors.length, QA.errors.join(' | ')); }],
]);
