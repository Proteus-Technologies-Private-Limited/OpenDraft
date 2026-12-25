// Join an invite-code session from an app and type a line. window.__qaJoin = { code, name }.
const { must, choose, raw } = QA; const { code, name } = window.__qaJoin;
return QA.run([['joins an invite session without an account', async () => {
  await choose('Tools', 'Collaboration', 'Join Collaboration'); const box = await QA.waitFor('#join-collab-link');
  QA.setValue(box, code); const n = await QA.waitFor('#join-collab-name'); QA.setValue(n, name); await QA.sleep(200);
  [...QA.dialog().querySelectorAll('button')].find((b) => /^Join/.test(raw(b))).click();
  await QA.waitFor(() => QA.editor()?.state.doc.textContent.includes('HOSTLINE one'), 25000, 'the host\'s script: ' + QA.toasts().join(' '));
  QA.editor().chain().focus('end').insertContent(' FROM-' + name).run(); await QA.sleep(2500);
  must(document.querySelector('.collab-encrypted'), 'no encrypted badge'); return raw(document.querySelector('.collab-encrypted'));
}]]);
