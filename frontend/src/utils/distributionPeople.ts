/** People for the distribution list (utils/distribution), read from what was typed or pasted. */
import { parseCsv } from './avImport';
import { csvDelimiter } from './rateList';
import type { NewPerson } from './distribution';

const EMAIL = /[^\s<>"',;]+@[^\s<>"',;]+/;

/**
 * People typed or pasted one per line, or copied from a spreadsheet: a name,
 * an email address and a group, in that order, with the address found wherever
 * it is ("Ana Ruiz <ana@example.com>" too). A row of headings is left out.
 */
export function readPeople(typed: string): NewPerson[] {
  return parseCsv(typed, csvDelimiter(typed)).flatMap((row, i): NewPerson[] => {
    const cells = row.map((c) => c.trim());
    if (i === 0 && !EMAIL.test(row.join(' ')) && cells.some((c) => /^e-?mail\b/i.test(c))) return [];
    let email = '';
    const rest = cells.map((cell) => {
      const found = email ? null : EMAIL.exec(cell);
      if (!found) return cell;
      email = found[0];
      return cell.replace(found[0], '').replace(/[<>()]/g, '').trim();
    }).filter(Boolean);
    const [name = '', group = ''] = rest;
    return name || email ? [{ name, email, group }] : [];
  });
}
