/**
 * Script coverage as a PDF and as a Word document, from the same report
 * (utils/scriptCoverage): the details, the logline, the verdicts and the
 * ratings grid first, where a busy executive looks, then the synopsis, the
 * comments and the characters.
 */
import type { jsPDF } from 'jspdf';
import type { CoverageReport } from './scriptCoverage';
import { hasRtl } from './bidi';
import { embedUnicodeFonts, requiredUnicodeFaces, type FontStyle, type StyledText } from './pdfUnicodeFont';
import { pdfTextKit } from './pdfTextKit';
import { tagPdf, untaggedPdf, type PdfRole } from './pdfTags';
import { setDocumentInfo } from './pdfDocumentInfo';
import { runFont } from './docxScriptFonts';

export interface CoverageFileOptions {
  /** The page, in inches: the script's own size. */
  page: { width: number; height: number };
  /** The language the report is written in, or null when it isn't clear. */
  language: string | null;
  /** The report's own words read right to left, so its tables do too. */
  rtl: boolean;
  /** Points for the lists' text, when it is to be read from further away. */
  listSize?: number;
}

export interface CoveragePdfOptions extends CoverageFileOptions {
  /** Write the reading order for screen readers. */
  tagged: boolean;
  /** "2 of 3", at the foot of each page. */
  pageLabel: (number: number, total: number) => string;
}

const fileTitle = (report: CoverageReport) => [report.title, report.heading].filter(Boolean).join(' - ');

/** Whether a paragraph reads right to left: by its first letter, as Word and a browser decide it. */
const readsRtl = (text: string) => hasRtl(/\p{L}/u.exec(text)?.[0] ?? '');

const reportLists = (report: CoverageReport) => [...(report.characters ? [report.characters] : []), ...(report.lists ?? [])];

const paragraphs = (body: string) => body.split(/\n+/).map((p) => p.trim()).filter(Boolean);

/** The mark in the grid: a letter, so it needs no symbol font and a screen reader says it. */
const MARK = 'X';

const MARGIN = 54;
const ACCENT: [number, number, number] = [44, 82, 130];
const MUTED = 90;
const SIZE = 10.5;
const LINE = SIZE * 1.4;

export async function coveragePdf(report: CoverageReport, options: CoveragePdfOptions): Promise<Uint8Array> {
  const { rtl } = options;
  const { default: JsPDF } = await import('jspdf');
  const size: [number, number] = [options.page.width * 72, options.page.height * 72];
  const pdf: jsPDF = new JsPDF({ unit: 'pt', format: size, orientation: size[0] > size[1] ? 'landscape' : 'portrait' });
  const tags = options.tagged ? tagPdf(pdf, { language: options.language, title: fileTitle(report) }) : untaggedPdf(pdf);
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const usable = pageW - MARGIN * 2;
  const bottom = pageH - MARGIN;

  const { grid, texts } = report;
  const lists = reportLists(report);
  const sections = [texts.logline, texts.synopsis, texts.comments].filter((s) => s !== null);
  const drawn: StyledText[] = [
    ...[report.heading, report.title, MARK, grid?.heading, ...lists.map((l) => l.heading),
      ...report.facts.map((f) => f.label), ...report.verdicts.flatMap((v) => [v.label, v.value]),
      ...sections.map((s) => s.heading), ...(grid?.ratings ?? []), ...lists.flatMap((l) => l.list.map((c) => c.name)),
    ].map((text) => ({ text: text ?? '', bold: true })),
    ...[report.title, options.pageLabel(1, 1), ...report.facts.map((f) => f.value), ...sections.map((s) => s.body),
      ...(grid?.rows ?? []).map((r) => r.label), ...lists.flatMap((l) => l.list.map((c) => c.about)),
    ].map((text) => ({ text })),
  ].map((item) => ({ ...item, sans: true }));
  const fonts = await embedUnicodeFonts(pdf, requiredUnicodeFaces(drawn), 0);
  const { measure, write, wrap } = await pdfTextKit(pdf, fonts);

  let y = MARGIN;
  const room = (height: number) => {
    if (y + height <= bottom) return;
    pdf.addPage();
    y = MARGIN;
  };
  /** The left edge of a box `x` in from the side the report starts on. */
  const from = (x: number, width: number) => (rtl ? pageW - MARGIN - x - width : MARGIN + x);
  /** A line inside a box, against the side its own words start on. */
  const line = (text: string, left: number, width: number, at: number, style: FontStyle, right = readsRtl(text)) =>
    (right ? write(text, left + width, at, style, { align: 'right' }) : write(text, left, at, style));
  /** One element wrapped to its box, over as many pages as it takes. */
  const block = (role: PdfRole, text: string, left: number, width: number, style: FontStyle, fontSize = SIZE) => {
    const lineH = fontSize * 1.4;
    const element = tags.element(role);
    const right = readsRtl(text);
    pdf.setFontSize(fontSize);
    for (const part of wrap(text, width, style)) {
      room(lineH);
      const at = y + fontSize;
      tags.mark(element, () => line(part, left, width, at, style, right));
      y += lineH;
    }
  };
  const heading = (text: string, under = SIZE) => {
    // Never alone at the foot of a page: two lines of what it heads come with it.
    y += 10;
    room(20 + under * 1.4 * 2);
    pdf.setTextColor(...ACCENT);
    block('H2', text, MARGIN, usable, 'bold', Math.max(12.5, under));
    pdf.setTextColor(0);
    y += 2;
  };
  const section = (part: { heading: string; body: string } | null) => {
    if (!part) return;
    heading(part.heading);
    for (const para of paragraphs(part.body)) {
      block('P', para, MARGIN, usable, 'normal');
      y += 5;
    }
  };

  pdf.setTextColor(...ACCENT);
  block('H1', report.heading, MARGIN, usable, 'bold', 20);
  pdf.setTextColor(0);
  pdf.setDrawColor(...ACCENT);
  pdf.setLineWidth(1.5);
  pdf.line(MARGIN, y + 3, pageW - MARGIN, y + 3);
  y += 14;

  // The details: each label beside its value, one element each.
  pdf.setFontSize(SIZE);
  const labelW = Math.min(usable * 0.4, Math.max(0, ...report.facts.map((f) => measure(f.label, 'bold'))) + 16);
  for (const fact of report.facts) {
    const labels = wrap(fact.label, labelW - 10, 'bold');
    const values = paragraphs(fact.value).flatMap((para) => wrap(para, usable - labelW, 'normal'));
    const element = tags.element('P');
    for (let i = 0; i < Math.max(labels.length, values.length); i++) {
      room(LINE);
      const at = y + SIZE;
      tags.mark(element, () => {
        if (labels[i]) line(labels[i], from(0, labelW - 10), labelW - 10, at, 'bold', rtl);
        if (values[i]) line(values[i], from(labelW, usable - labelW), usable - labelW, at, 'normal', rtl);
      });
      y += LINE;
    }
    y += 2;
  }

  section(texts.logline);

  if (report.verdicts.length) {
    const gap = 14;
    const columns = Math.max(2, report.verdicts.length);
    const width = (usable - gap * (columns - 1)) / columns;
    const inner = width - 24;
    pdf.setFontSize(9);
    const labels = report.verdicts.map((v) => wrap(v.label, inner, 'normal'));
    const labelH = Math.max(...labels.map((l) => l.length)) * 12;
    // Smaller on a narrow page, where three boxes can't hold a word at full size.
    const words = report.verdicts.flatMap((v) => v.value.split(/\s+/));
    let valueSize = 15;
    pdf.setFontSize(valueSize);
    while (valueSize > 8 && words.some((word) => measure(word, 'bold') > inner)) pdf.setFontSize(--valueSize);
    const values = report.verdicts.map((v) => wrap(v.value, inner, 'bold'));
    const height = labelH + 22 + Math.max(...values.map((l) => l.length)) * 18;
    y += 12;
    room(height);
    report.verdicts.forEach((_, i) => {
      const box = from(i * (width + gap), width);
      pdf.setFillColor(237, 242, 249);
      pdf.rect(box, y, width, height, 'F');
      const element = tags.element('P');
      tags.mark(element, () => {
        pdf.setFontSize(9);
        pdf.setTextColor(MUTED);
        labels[i].forEach((part, n) => line(part, box + 12, inner, y + 18 + n * 12, 'normal', rtl));
        pdf.setFontSize(valueSize);
        pdf.setTextColor(...ACCENT);
        values[i].forEach((part, n) => line(part, box + 12, inner, y + labelH + 26 + n * 18, 'bold', rtl));
        pdf.setTextColor(0);
      });
    });
    y += height + 4;
  }

  if (grid) {
    const areaW = usable * 0.36;
    const cellW = (usable - areaW) / grid.ratings.length;
    pdf.setFontSize(9.5);
    const heads = grid.ratings.map((rating) => wrap(rating, cellW - 8, 'bold'));
    const areas = grid.rows.map((row) => wrap(row.label, areaW - 12, 'normal'));
    const headH = Math.max(...heads.map((h) => h.length)) * 13 + 8;
    const heights = areas.map((lines) => lines.length * 13 + 8);
    // The grid is read across at a glance, so it is only split when it is
    // taller than a page, and then its headings are drawn again.
    y += 10;
    room(Math.min(22 + headH + heights.reduce((sum, h) => sum + h, 0), bottom - MARGIN));
    pdf.setTextColor(...ACCENT);
    block('H2', grid.heading, MARGIN, usable, 'bold', 12.5);
    pdf.setTextColor(0);
    y += 4;
    pdf.setFontSize(9.5);
    pdf.setLineWidth(0.5);
    pdf.setDrawColor(170);
    const middle = (text: string, column: number, at: number) =>
      write(text, from(areaW + column * cellW, cellW) + cellW / 2, at, 'bold', { align: 'center' });
    const table = tags.element('Table');
    const shade = () => {
      pdf.setFillColor(237, 242, 249);
      pdf.rect(MARGIN, y, usable, headH, 'F');
    };
    const head = (lines: string[], column: number) => {
      pdf.rect(from(areaW + column * cellW, cellW), y, cellW, headH);
      lines.forEach((part, n) => middle(part, column, y + 14 + n * 13));
    };
    tags.open(table);
    shade();
    tags.open(tags.element('TR'));
    heads.forEach((lines, column) => tags.tag('TH', () => head(lines, column), { scope: 'Column' }));
    tags.close();
    y += headH;
    grid.rows.forEach((row, r) => {
      const page = pdf.getNumberOfPages();
      room(heights[r]);
      if (pdf.getNumberOfPages() > page) {
        tags.artifact(() => {
          shade();
          heads.forEach(head);
        });
        y += headH;
      }
      tags.open(tags.element('TR'));
      tags.tag('TH', () => {
        pdf.rect(from(0, areaW), y, areaW, heights[r]);
        areas[r].forEach((part, n) => line(part, from(6, areaW - 12), areaW - 12, y + 14 + n * 13, 'normal', rtl));
      }, { scope: 'Row' });
      grid.ratings.forEach((_, column) => tags.tag('TD', () => {
        pdf.rect(from(areaW + column * cellW, cellW), y, cellW, heights[r]);
        if (row.marked === column) middle(MARK, column, y + 14);
      }));
      tags.close();
      y += heights[r];
    });
    tags.close();
    y += 4;
  }

  section(texts.synopsis);
  section(texts.comments);

  const listSize = options.listSize ?? SIZE;
  for (const { heading: title, list } of lists) {
    if (title) heading(title, listSize);
    for (const c of list) {
      room(listSize * 1.4 * (c.name && c.about ? 2 : 1));
      if (c.name) block('P', c.name, MARGIN, usable, 'bold', listSize);
      for (const para of paragraphs(c.about)) block('P', para, MARGIN, usable, 'normal', listSize);
      y += Math.floor(listSize / 2);
    }
  }

  const total = pdf.getNumberOfPages();
  for (let n = 1; n <= total; n++) {
    pdf.setPage(n);
    pdf.setFontSize(8.5);
    pdf.setTextColor(MUTED);
    const label = options.pageLabel(n, total);
    const labelW = measure(label, 'normal');
    const foot = pageH - MARGIN / 2;
    line(wrap(report.title, usable - labelW - 20, 'normal')[0] ?? '', from(0, usable - labelW - 20), usable - labelW - 20, foot, 'normal', rtl);
    write(label, from(usable - labelW, labelW), foot, 'normal');
    pdf.setTextColor(0);
  }
  setDocumentInfo(pdf, { title: fileTitle(report), author: report.reader, language: options.language, encrypted: false });
  return new Uint8Array(pdf.output('arraybuffer'));
}

/** Twips to an inch, the unit Word measures a page in. */
const TWIPS = 1440;
const WORD_FONT = 'Arial';

export async function coverageDocx(report: CoverageReport, options: CoverageFileOptions): Promise<Blob> {
  const {
    AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
  } = await import('docx');
  const { docxRunLanguage } = await import('./docxExporter');
  const { rtl } = options;
  const width = Math.round((options.page.width - 2) * TWIPS);
  const run = (text: string, style: { bold?: boolean; size?: number; color?: string } = {}) =>
    new TextRun({ text, font: runFont(text, WORD_FONT), rightToLeft: readsRtl(text), ...style });
  const color = ACCENT.map((n) => n.toString(16).padStart(2, '0')).join('');
  const heading = (text: string, first = false, size = 0) => new Paragraph({
    heading: first ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, bidirectional: readsRtl(text), keepNext: true,
    spacing: { before: first ? 0 : 240, after: first ? 160 : 60 },
    children: [run(text, { bold: true, size: first ? 40 : Math.max(25, size), color })],
  });
  const body = (text: string, style: { bold?: boolean; size?: number; keepNext?: boolean; after?: number } = {}) => new Paragraph({
    bidirectional: readsRtl(text), keepNext: style.keepNext, spacing: { after: style.after ?? 100, line: 288 },
    children: [run(text, { bold: style.bold, size: style.size ?? 21 })],
  });
  const section = (part: { heading: string; body: string } | null) =>
    (part ? [heading(part.heading), ...paragraphs(part.body).map((para) => body(para))] : []);
  const none = { style: BorderStyle.NONE, size: 0, color: 'auto' };
  const borderless = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };

  const cell = (text: string, w: number, style: { bold?: boolean; center?: boolean; size?: number; fill?: string } = {}) => new TableCell({
    width: { size: w, type: WidthType.DXA },
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
    ...(style.fill ? { shading: { fill: style.fill } } : {}),
    children: (paragraphs(text).length ? paragraphs(text) : ['']).map((para) => new Paragraph({
      bidirectional: rtl, alignment: style.center ? AlignmentType.CENTER : undefined,
      children: para ? [run(para, { bold: style.bold, size: style.size ?? 21 })] : [],
    })),
  });
  /** Details and verdicts: a label beside its value. */
  const pairs = (rows: { label: string; value: string }[], size?: number) => {
    const widths = [Math.round(width * 0.36), width - Math.round(width * 0.36)];
    return new Table({
      width: { size: width, type: WidthType.DXA }, columnWidths: widths, visuallyRightToLeft: rtl, borders: borderless,
      rows: rows.map((row) => new TableRow({
        cantSplit: true, children: [cell(row.label, widths[0], { bold: true }), cell(row.value, widths[1], { size, bold: !!size })],
      })),
    });
  };

  const { grid, texts } = report;
  // Word counts in half points.
  const listSize = options.listSize && options.listSize * 2;
  const children = [heading(report.heading, true), ...(report.facts.length ? [pairs(report.facts)] : []), ...section(texts.logline)];
  if (report.verdicts.length) children.push(new Paragraph({ spacing: { after: 60 }, children: [] }), pairs(report.verdicts, 28));
  if (grid) {
    const areaW = Math.round(width * 0.36);
    const cellW = Math.floor((width - areaW) / grid.ratings.length);
    children.push(heading(grid.heading), new Table({
      width: { size: areaW + cellW * grid.ratings.length, type: WidthType.DXA },
      columnWidths: [areaW, ...grid.ratings.map(() => cellW)],
      visuallyRightToLeft: rtl,
      rows: [
        new TableRow({
          tableHeader: true, cantSplit: true,
          children: [cell('', areaW, { fill: 'EDF2F9' }), ...grid.ratings.map((rating) => cell(rating, cellW, { bold: true, center: true, fill: 'EDF2F9' }))],
        }),
        ...grid.rows.map((row) => new TableRow({
          cantSplit: true,
          children: [cell(row.label, areaW), ...grid.ratings.map((_, i) => cell(row.marked === i ? MARK : '', cellW, { bold: true, center: true }))],
        })),
      ],
    }));
  }
  children.push(...section(texts.synopsis), ...section(texts.comments));
  for (const { heading: title, list } of reportLists(report)) {
    children.push(...(title ? [heading(title, false, listSize)] : []), ...list.flatMap((c) => {
      const about = paragraphs(c.about);
      return [
        ...(c.name ? [body(c.name, { bold: true, size: listSize, keepNext: !!about.length, after: about.length ? 0 : 100 })] : []),
        ...about.map((para, i) => body(para, { size: listSize, after: i < about.length - 1 ? 0 : 100 })),
      ];
    }));
  }

  return Packer.toBlob(new Document({
    title: fileTitle(report),
    creator: report.reader,
    styles: { default: { document: { run: { font: WORD_FONT, ...(options.language ? { language: docxRunLanguage(options.language) } : {}) } } } },
    sections: [{
      properties: { page: {
        size: { width: Math.round(options.page.width * TWIPS), height: Math.round(options.page.height * TWIPS) },
        margin: { top: TWIPS, right: TWIPS, bottom: TWIPS, left: TWIPS },
      } },
      children,
    }],
  }));
}
