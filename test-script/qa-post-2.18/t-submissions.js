// #349 Submissions tab + #352 follow-ups. Expects one fresh entry, details open (from "+ Add Submission").
await QA.go(`/project/${window.__qaProject}`);
await QA.click('button', 'Submissions', true);
await QA.sleep(600);
const body = () => document.querySelector('.project-view-body');
const out = {};
if (!body().querySelector('input[placeholder="Company/Person"]')) {
  if (!body().querySelector('[aria-label^="Details for"]')) await QA.click('button', 'Add Submission');
  else await QA.click(body().querySelector('[aria-label^="Details for"]'));
  await QA.sleep(500);
}
await QA.type(body().querySelector('input[placeholder="Company/Person"]'), 'Acme Pictures');
await QA.type(body().querySelector('input[placeholder="e.g. Query"]'), 'Query');
await QA.type(body().querySelector('input[type=date]'), '2026-10-01');
await QA.sleep(800);
out.afterEdit = QA.text(body()).slice(0, 400);
const follow = [...body().querySelectorAll('button')].find((b) => /follow up/i.test(QA.text(b)) && !/after/i.test(QA.text(b)));
out.followUpOffered = follow ? QA.text(follow) : null;
if (follow) {
  await QA.click(follow);
  const note = await QA.waitFor(() => body().querySelector('.submission-follow-up textarea'));
  out.note = note.value.slice(0, 200);
  await QA.click('.submission-follow-up button', 'Mark as Followed Up');
  await QA.sleep(800);
  out.afterMark = {
    followUpStill: [...body().querySelectorAll('button')].some((b) => /^follow up/i.test(QA.text(b))),
    history: [...body().querySelectorAll('.submission-history li')].map(QA.text),
  };
}
// Change the status from the row.
await QA.click(body().querySelector('[aria-label^="Status for"]'));
await QA.sleep(300);
await QA.click('[role=option], [role=menuitem], li, button', 'Considering', true);
await QA.sleep(800);
out.afterStatus = {
  status: QA.text(body().querySelector('[aria-label^="Status for"]')),
  counts: QA.text(body()).match(/Waiting: \d+ · Interested: \d+ · Passed: \d+/)?.[0],
  history: [...body().querySelectorAll('.submission-history li')].map(QA.text),
};
// Persisted: leave and come back.
await QA.go('/projects');
await QA.go(`/project/${window.__qaProject}`);
await QA.click('button', 'Submissions', true);
await QA.sleep(800);
out.afterReload = QA.text(body()).slice(0, 300);
return out;
