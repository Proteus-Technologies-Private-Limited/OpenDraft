/** The chapters still to post as a ZIP: a web page each, and the schedule as a spreadsheet. */
import JSZip from 'jszip';
import { gridToCsv } from './avSpreadsheet';
import { escapeXml as esc } from './epubExporter';
import { sanitizeExportFilename } from './exportFilename';
import {
  chapterHtml, noteHtml, postedStates, releaseDates, type SerialChapter, type SerialSettings,
} from './serialChapters';
import { dayKey } from './writingGoals';

const page = (title: string, language: string, rtl: boolean, body: string) => `<!DOCTYPE html>
<html lang="${esc(language)}"${rtl ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
</head>
<body>
${body}
</body>
</html>
`;

export async function serialPack(chapters: SerialChapter[], settings: SerialSettings, language: string): Promise<Uint8Array> {
  const { site, notes } = settings;
  const schedule = settings.schedules[site];
  const states = postedStates(chapters, schedule.posted);
  const dates = releaseDates(states, schedule);
  const zip = new JSZip();
  const digits = Math.max(2, String(chapters.length).length);
  const rows: string[][] = [['Chapter', 'Title', 'Words', 'Release date', 'File']];
  chapters.forEach((chapter, i) => {
    if (states[i] !== 'no') return;
    const file = `${String(chapter.number).padStart(digits, '0')} - ${sanitizeExportFilename(chapter.title)}.html`;
    const date = dates[i];
    zip.file(file, page(chapter.title, language, chapter.rtl, chapterHtml(chapter, site, site === 'substack' ? notes : undefined)));
    rows.push([String(chapter.number), chapter.title, String(chapter.words), date ? dayKey(date) : '', file]);
  });
  if (site === 'royalroad') {
    const rtl = chapters.some((c) => c.rtl);
    if (notes.before.trim()) zip.file('Note before.html', page('Note before', language, rtl, noteHtml(notes.before)));
    if (notes.after.trim()) zip.file('Note after.html', page('Note after', language, rtl, noteHtml(notes.after)));
  }
  // The mark at the start is what makes Excel read the file as UTF-8.
  zip.file('Schedule.csv', `\uFEFF${gridToCsv(rows)}`);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
