// #353 Series Reports: each report renders with a column per episode.
await QA.go(`/project/${window.__qaProject}`);
await QA.click('button', 'Series Reports');
const d = await QA.waitFor(() => QA.dialog());
await QA.waitFor(() => d.querySelector('table'), 15000, 'report table');
const out = {};
const tabs = [...d.querySelectorAll('[role=tab], .report-list button, .report-browser button, li button')].filter(QA.visible);
out.tabs = tabs.map(QA.text).slice(0, 10);
const readTable = () => {
  const t = d.querySelector('table');
  return { head: [...t.querySelectorAll('thead th')].map(QA.text), rows: [...t.querySelectorAll('tbody tr')].slice(0, 6).map((r) => [...r.children].map(QA.text).join(' | ')) };
};
out.first = readTable();
for (const name of ['Locations Across Episodes', 'Episodes']) {
  const tab = [...d.querySelectorAll('button, [role=option], [role=tab]')].find((b) => QA.visible(b) && QA.text(b).startsWith(name) && !QA.text(b).startsWith(name + ' Across'));
  if (tab) { await QA.click(tab); await QA.sleep(800); out[name] = readTable(); }
}
out.exportButtons = [...d.querySelectorAll('button')].map(QA.text).filter((t) => /csv|pdf|export/i.test(t));
await QA.click([...d.querySelectorAll('button')].find((b) => /close|cancel|done/i.test(QA.text(b))) || d.querySelector('.dialog-actions button'));
return out;
