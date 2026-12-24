/** The chapters still to post as a ZIP: a web page each, and the schedule as a spreadsheet. */
import JSZip from 'jszip';
import { gridToCsv } from './avSpreadsheet';
import { escapeXml as esc } from './epubExporter';
import { sanitizeExportFilename } from './exportFilename';
import {
  chapterHtml, noteHtml, postedStates, releaseDates, type SerialChapter, type SerialSettings,
} from './serialChapters';
import { dayKey } from './writingGoals';

/** The words the files carry, in the writer's language. */
export interface SerialPackLabels {
  columns: { chapter: string; title: string; words: string; date: string; file: string };
  noteBefore: string;
  noteAfter: string;
}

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

export async function serialPack(
  chapters: SerialChapter[], settings: SerialSettings, language: string, labels: SerialPackLabels,
): Promise<Uint8Array> {
  const { site, notes } = settings;
  const { columns } = labels;
  const schedule = settings.schedules[site];
  const states = postedStates(chapters, schedule.posted);
  const dates = releaseDates(states, schedule);
  const zip = new JSZip();
  const digits = Math.max(2, String(chapters.length).length);
  const rows: string[][] = [[columns.chapter, columns.title, columns.words, columns.date, columns.file]];
  chapters.forEach((chapter, i) => {
    if (states[i] !== 'no') return;
    const file = `${String(chapter.number).padStart(digits, '0')} - ${sanitizeExportFilename(chapter.title)}.html`;
    const date = dates[i];
    zip.file(file, page(chapter.title, language, chapter.rtl, chapterHtml(chapter, site, site === 'substack' ? notes : undefined)));
    rows.push([String(chapter.number), chapter.title, String(chapter.words), date ? dayKey(date) : '', file]);
  });
  if (site === 'royalroad') {
    const rtl = chapters.some((c) => c.rtl);
    const addNote = (label: string, note: string) => {
      if (note.trim()) zip.file(`${sanitizeExportFilename(label)}.html`, page(label, language, rtl, noteHtml(note)));
    };
    addNote(labels.noteBefore, notes.before);
    addNote(labels.noteAfter, notes.after);
  }
  // The mark at the start is what makes Excel read the file as UTF-8.
  zip.file('Schedule.csv', `\uFEFF${gridToCsv(rows)}`);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
