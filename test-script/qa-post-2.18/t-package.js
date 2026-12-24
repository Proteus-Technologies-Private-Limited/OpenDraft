// From an open script: File → Export → Submissions and Pitch → Submission Package…, fill it in, save.
// window.__qaAnon = true for an anonymous package.
const out = {};
await QA.menu('File');
await QA.click('.menu-dropdown [role=menuitem]', 'Export');
await QA.click('.menu-dropdown [role=menuitem]', 'Submissions and Pitch');
await QA.click('.menu-dropdown [role=menuitem]', 'Submission Package');
await QA.sleep(1000);
const d = await QA.waitFor(() => QA.dialog());
const field = (label) => {
  const l = [...d.querySelectorAll('label')].find((x) => QA.text(x).startsWith(label));
  return l && (l.control || l.querySelector('input,textarea') || d.querySelector(`#${l.htmlFor}`));
};
for (const [label, value] of [['Written by', 'Q. A. Writer'], ['Logline', 'A harbour worker waits for a friend who may never come.'], ['Genre', 'Drama'], ['Recipient', 'Acme Pictures']]) {
  const f = field(label); if (f) await QA.type(f, value); else out[`missing:${label}`] = true;
}
const anon = [...d.querySelectorAll('label')].find((l) => /^Anonymous/.test(QA.text(l)))?.querySelector('input');
if (anon) QA.setChecked(anon, !!window.__qaAnon);
const query = [...d.querySelectorAll('label')].find((l) => /^Query letter \(text/.test(QA.text(l)))?.querySelector('input');
if (query) QA.setChecked(query, true);
await QA.sleep(500);
const letter = [...d.querySelectorAll('textarea')].find((t) => /Acme|Dear|Hi/.test(t.value));
out.letter = letter ? letter.value.slice(0, 200) : null;
out.letterShown = !!letter;
await QA.click([...d.querySelectorAll('button')].find((b) => QA.text(b) === 'Save Package…'));
await QA.sleep(6000);
out.status = [...document.querySelectorAll('.a11y-only')].map(QA.text).filter(Boolean);
out.errors = QA.errors;
return out;
