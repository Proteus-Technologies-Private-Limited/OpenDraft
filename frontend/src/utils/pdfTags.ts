/**
 * A tagged PDF (ISO 32000-1 §14.8): the reading order and roles a screen
 * reader follows — headings, paragraphs, and pictures with their alt text —
 * written beside what jsPDF draws.
 *
 * jsPDF draws pages but keeps no structure, so this adds it through jsPDF's
 * own extension points, as its annotation plugin does: each tagged drawing is
 * wrapped in a marked-content sequence with its own MCID, and when the file is
 * written the structure tree is added to it — a StructElem per sequence under
 * one Document element, the ParentTree that maps each page back to them, and
 * the catalog's StructTreeRoot and MarkInfo.
 *
 * Everything a document draws must be tagged, or marked as an artifact (page
 * numbers, frame borders): a reader that sees a tagged file reads the tags,
 * and drawing outside them is skipped.
 */
import type { jsPDF } from 'jspdf';

export type PdfRole = 'H1' | 'H2' | 'H3' | 'P' | 'Caption' | 'Figure';

export interface PdfTagger {
  /** Draw `draw` as one structure element of `role`; a Figure carries its `alt`. */
  tag(role: PdfRole, draw: () => void, alt?: string): void;
  /** Draw `draw` as decoration a reader skips: page numbers, rules, borders. */
  artifact(draw: () => void): void;
}

interface Element {
  role: PdfRole;
  page: number;
  mcid: number;
  alt?: string;
}

interface Internal {
  write: (...s: string[]) => void;
  newObjectDeferred: () => number;
  newObjectDeferredBegin: (id: number, output: boolean) => void;
  getCurrentPageInfo: () => { pageNumber: number };
  getPageInfo: (page: number) => { objId: number };
  events: { subscribe: (topic: string, handler: (data: { pageNumber: number }) => void) => void };
}

/** A string for the file's own text: UTF-16BE with its byte-order mark, as hex, so any script survives. */
export function pdfUnicodeString(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

/** Start tagging `pdf`. Call before anything is drawn. */
export function tagPdf(pdf: jsPDF): PdfTagger {
  const internal = pdf.internal as unknown as Internal;
  const elements: Element[] = [];
  const nextMcid = new Map<number, number>();
  const pageOf = () => internal.getCurrentPageInfo().pageNumber;
  // Marked content and MarkInfo are PDF 1.4; jsPDF's header says 1.3.
  (pdf as unknown as { __private__?: { setPdfVersion?(v: string): void } }).__private__?.setPdfVersion?.('1.4');

  internal.events.subscribe('putPage', ({ pageNumber }) => {
    // Its key into the ParentTree, and tab order by structure.
    internal.write(`/StructParents ${pageNumber - 1}`, '/Tabs /S');
  });

  let rootId = 0;
  internal.events.subscribe('postPutResources', () => {
    rootId = internal.newObjectDeferred();
    const documentId = internal.newObjectDeferred();
    const parentTreeId = internal.newObjectDeferred();
    const ids = elements.map(() => internal.newObjectDeferred());
    elements.forEach((element, i) => {
      internal.newObjectDeferredBegin(ids[i], true);
      const alt = element.alt !== undefined ? ` /Alt ${pdfUnicodeString(element.alt)}` : '';
      internal.write(`<< /Type /StructElem /S /${element.role} /P ${documentId} 0 R /Pg ${internal.getPageInfo(element.page).objId} 0 R /K ${element.mcid}${alt} >>`);
      internal.write('endobj');
    });
    internal.newObjectDeferredBegin(documentId, true);
    internal.write(`<< /Type /StructElem /S /Document /P ${rootId} 0 R /K [${ids.map((id) => `${id} 0 R`).join(' ')}] >>`);
    internal.write('endobj');
    // Each page's elements, in MCID order.
    const pages = pdf.getNumberOfPages();
    const nums: string[] = [];
    for (let page = 1; page <= pages; page++) {
      const onPage = elements.map((e, i) => ({ e, id: ids[i] })).filter(({ e }) => e.page === page).sort((a, b) => a.e.mcid - b.e.mcid);
      nums.push(`${page - 1} [${onPage.map(({ id }) => `${id} 0 R`).join(' ')}]`);
    }
    internal.newObjectDeferredBegin(parentTreeId, true);
    internal.write(`<< /Nums [${nums.join(' ')}] >>`);
    internal.write('endobj');
    internal.newObjectDeferredBegin(rootId, true);
    internal.write(`<< /Type /StructTreeRoot /K ${documentId} 0 R /ParentTree ${parentTreeId} 0 R /ParentTreeNextKey ${pages} >>`);
    internal.write('endobj');
  });

  internal.events.subscribe('putCatalog', () => {
    internal.write(`/StructTreeRoot ${rootId} 0 R`, '/MarkInfo << /Marked true >>');
  });

  return {
    tag(role, draw, alt) {
      const page = pageOf();
      const mcid = nextMcid.get(page) ?? 0;
      nextMcid.set(page, mcid + 1);
      elements.push({ role, page, mcid, ...(role === 'Figure' ? { alt: alt ?? '' } : {}) });
      internal.write(`/${role} << /MCID ${mcid} >> BDC`);
      try {
        draw();
      } finally {
        internal.write('EMC');
      }
    },
    artifact(draw) {
      internal.write('/Artifact BMC');
      try {
        draw();
      } finally {
        internal.write('EMC');
      }
    },
  };
}
