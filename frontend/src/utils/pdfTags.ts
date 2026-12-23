/**
 * A tagged PDF (ISO 32000-1 §14.8): the reading order and roles a screen
 * reader follows — headings, paragraphs, tables, and pictures with their alt
 * text — written beside what jsPDF draws.
 *
 * jsPDF draws pages but keeps no structure, so this adds it through jsPDF's
 * own extension points, as its annotation plugin does: each tagged drawing is
 * wrapped in a marked-content sequence with its own MCID, and when the file is
 * written the structure tree is added to it — the StructElems under one
 * Document element, the ParentTree that maps each page back to them, and the
 * catalog's StructTreeRoot and MarkInfo.
 *
 * A reader that sees a tagged file reads the tags and skips the rest, so
 * whatever is drawn outside a tag — page numbers, headers, rules, revision
 * marks, watermarks — is marked as an artifact when the page is written. A
 * document tags what it means to be read and nothing else needs doing.
 */
import type { jsPDF } from 'jspdf';

export type PdfRole =
  | 'Sect' | 'H1' | 'H2' | 'H3' | 'P' | 'Note' | 'Caption' | 'Figure'
  | 'Table' | 'TR' | 'TH' | 'TD';

export interface TagOptions {
  /** A Figure's alt text. */
  alt?: string;
  /** What a reader says in place of the drawn text, such as a scene heading with its number. */
  actualText?: string;
  /** The element's language, when it differs from the document's (BCP 47). */
  lang?: string;
  /** A header cell's scope. */
  scope?: 'Column' | 'Row';
}

/** One element of the structure tree. */
export interface PdfElement { role: PdfRole }

export interface PdfTagger {
  /** Draw `draw` as one structure element of `role`, inside the open group; a Figure carries its `alt`. */
  tag(role: PdfRole, draw: () => void, alt?: string | TagOptions): void;
  /** Draw `draw` as decoration a reader skips. Anything drawn outside a tag is skipped anyway. */
  artifact(draw: () => void): void;
  /** Add an element, inside the open group, to draw into later with `mark` — a table cell that runs over a page. */
  element(role: PdfRole, options?: TagOptions): PdfElement;
  /** Draw `draw` as more of `element`'s content, on whatever page is current. */
  mark(element: PdfElement, draw: () => void): void;
  /** Open `element`, so what is tagged next goes inside it, until `close`. */
  open(element: PdfElement): void;
  close(): void;
  /** Delete a page from the file and its content from the tree. */
  deletePage(page: number): void;
}

interface ContentRef { page: number; mcid: number }

interface Node extends PdfElement {
  options: TagOptions;
  kids: Array<Node | ContentRef>;
}

interface Internal {
  write: (...s: string[]) => void;
  newObjectDeferred: () => number;
  newObjectDeferredBegin: (id: number, output: boolean) => void;
  getCurrentPageInfo: () => { pageNumber: number };
  getPageInfo: (page: number) => { objId: number };
  pdfEscape: (value: string) => string;
  encryption?: { encryptor: (objectId: number, generation: number) => (data: string) => string } | null;
  events: { subscribe: (topic: string, handler: (data: { pageNumber: number; page: string[] }) => void) => void };
}

/** A string for the file's own text: UTF-16BE with its byte-order mark, as hex, so any script survives. */
export function pdfUnicodeString(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

const OPENS = /^(\/\w+ << \/MCID \d+ >> BDC|\/Artifact BMC)$/;

/**
 * Wrap every run of a page's content that no tag holds as an artifact, so a
 * reader skips it rather than reading it out of order. Marked content may
 * not straddle a text object, so a run is only wrapped where none is open.
 */
export function markUntagged(content: string[]): string[] {
  const out: string[] = [];
  let depth = 0;
  let run: string[] = [];
  const flush = () => {
    if (run.some((s) => s.trim())) out.push('/Artifact BMC', ...run, 'EMC');
    else out.push(...run);
    run = [];
  };
  for (const line of content) {
    if (OPENS.test(line)) {
      if (depth === 0) flush();
      depth++;
      out.push(line);
    } else if (line === 'EMC' && depth > 0) {
      depth--;
      out.push(line);
    } else if (depth > 0) {
      out.push(line);
    } else {
      run.push(line);
    }
  }
  flush();
  return out;
}

/** The PDF's own text string: UTF-16BE with its byte-order mark, as bytes. */
function utf16(text: string): string {
  let out = '\u00fe\u00ff';
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    out += String.fromCharCode(unit >> 8, unit & 0xff);
  }
  return out;
}

/** UTF-8 bytes, one per character, as jsPDF writes the file. */
function utf8(text: string): string {
  return Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join('');
}

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const HEADINGS: PdfRole[] = ['H1', 'H2', 'H3'];

/**
 * Headings that never skip a level, as PDF/UA asks of a file without a
 * section structure: sides that open on a scene, with its act on a page left
 * out, start at the top level instead of the third.
 */
function levelHeadings(root: Node): void {
  let previous = 0;
  const walk = (node: Node) => {
    for (const kid of node.kids) {
      if (!('role' in kid)) continue;
      const level = HEADINGS.indexOf(kid.role) + 1;
      if (level > 0) {
        const fitted = Math.min(level, previous + 1);
        kid.role = HEADINGS[fitted - 1];
        previous = fitted;
      }
      walk(kid);
    }
  };
  walk(root);
}

export interface TagPdfOptions {
  /** The document's language, as a BCP 47 tag; written on the Document element, where an encrypted file keeps it too. */
  language?: string | null;
  /** The document's title, written to its XMP metadata, where PDF/UA looks for it. */
  title?: string;
}

/** A tagger that only draws: for a file not to be tagged, or a jsPDF without the hooks tagging needs. */
export function untaggedPdf(pdf: jsPDF): PdfTagger {
  const element = (role: PdfRole): PdfElement => ({ role });
  return {
    tag: (_role, draw) => draw(),
    artifact: (draw) => draw(),
    element,
    mark: (_element, draw) => draw(),
    open: () => {},
    close: () => {},
    deletePage: (page) => pdf.deletePage(page),
  };
}

/**
 * Start tagging `pdf`. Call before anything is drawn. This reaches into
 * jsPDF beyond its public API, so where those hooks are missing the file is
 * drawn untagged rather than not at all.
 */
export function tagPdf(pdf: jsPDF, options: TagPdfOptions = {}): PdfTagger {
  const internal = pdf.internal as unknown as Internal | undefined;
  if (!internal?.events?.subscribe || !internal.newObjectDeferred || !internal.getCurrentPageInfo) return untaggedPdf(pdf);
  const document: Node = { role: 'Sect', options: {}, kids: [] };
  const stack: Node[] = [document];
  const nextMcid = new Map<number, number>();
  const refs: ContentRef[] = [];
  const pageOf = () => internal.getCurrentPageInfo().pageNumber;
  // Marked content and MarkInfo are PDF 1.4; jsPDF's header says 1.3.
  (pdf as unknown as { __private__?: { setPdfVersion?(v: string): void } }).__private__?.setPdfVersion?.('1.4');

  const wrapped = new WeakSet<string[]>();
  internal.events.subscribe('putPage', ({ pageNumber, page }) => {
    // Its key into the ParentTree, and tab order by structure.
    internal.write(`/StructParents ${pageNumber - 1}`, '/Tabs /S');
    if (Array.isArray(page) && !wrapped.has(page)) {
      page.splice(0, page.length, ...markUntagged(page));
      wrapped.add(page);
    }
  });

  let rootId = 0;
  let metadataId = 0;
  internal.events.subscribe('postPutResources', () => {
    const encryption = internal.encryption ?? null;
    const string = (objectId: number, text: string) =>
      encryption ? `(${internal.pdfEscape(encryption.encryptor(objectId, 0)(utf16(text)))})` : pdfUnicodeString(text);
    const pages = pdf.getNumberOfPages();
    const keep = (kid: Node | ContentRef): boolean =>
      'role' in kid ? (kid.kids = kid.kids.filter(keep)).length > 0 : kid.page >= 1 && kid.page <= pages;
    document.kids = document.kids.filter(keep);
    levelHeadings(document);

    rootId = internal.newObjectDeferred();
    const parentTreeId = internal.newObjectDeferred();
    const ids = new Map<Node, number>();
    const owner = new Map<ContentRef, number>();
    const all: Array<{ node: Node; parent: number }> = [];
    const assign = (node: Node, parent: number) => {
      const id = internal.newObjectDeferred();
      ids.set(node, id);
      all.push({ node, parent });
      for (const kid of node.kids) {
        if ('role' in kid) assign(kid, id);
        else owner.set(kid, id);
      }
    };
    assign(document, rootId);

    for (const { node, parent } of all) {
      const id = ids.get(node)!;
      const contents = node.kids.filter((k): k is ContentRef => !('role' in k));
      const firstPage = contents[0]?.page;
      const kids = node.kids.map((kid) => {
        if ('role' in kid) return `${ids.get(kid)} 0 R`;
        return kid.page === firstPage
          ? String(kid.mcid)
          : `<< /Type /MCR /Pg ${internal.getPageInfo(kid.page).objId} 0 R /MCID ${kid.mcid} >>`;
      });
      const isDocument = node === document;
      const role = isDocument ? 'Document' : node.role;
      const entries = [`/Type /StructElem /S /${role} /P ${parent} 0 R`];
      if (firstPage !== undefined) entries.push(`/Pg ${internal.getPageInfo(firstPage).objId} 0 R`);
      entries.push(`/K [${kids.join(' ')}]`);
      if (node.role === 'Figure') entries.push(`/Alt ${string(id, node.options.alt ?? '')}`);
      if (node.options.actualText) entries.push(`/ActualText ${string(id, node.options.actualText)}`);
      if (node.options.lang) entries.push(`/Lang ${string(id, node.options.lang)}`);
      if (node.options.scope) entries.push(`/A << /O /Table /Scope /${node.options.scope} >>`);
      if (isDocument && options.language) entries.push(`/Lang ${string(id, options.language)}`);
      internal.newObjectDeferredBegin(id, true);
      internal.write(`<< ${entries.join(' ')} >>`);
      internal.write('endobj');
    }

    // Each page's content, in MCID order, back to the element that owns it.
    const nums: string[] = [];
    for (let page = 1; page <= pages; page++) {
      const onPage = refs.filter((r) => r.page === page && owner.has(r)).sort((a, b) => a.mcid - b.mcid);
      nums.push(`${page - 1} [${onPage.map((r) => `${owner.get(r)} 0 R`).join(' ')}]`);
    }
    internal.newObjectDeferredBegin(parentTreeId, true);
    internal.write(`<< /Nums [${nums.join(' ')}] >>`);
    internal.write('endobj');
    internal.newObjectDeferredBegin(rootId, true);
    internal.write(`<< /Type /StructTreeRoot /K [${ids.get(document)} 0 R] /ParentTree ${parentTreeId} 0 R /ParentTreeNextKey ${pages} >>`);
    internal.write('endobj');

    // The title in XMP, where PDF/UA readers look for it. An encrypted file
    // would need it encrypted too, so it keeps only its document information.
    metadataId = 0;
    if (options.title && !encryption) {
      metadataId = internal.newObjectDeferred();
      const xmp = utf8([
        '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
        '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
        '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">',
        `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(options.title)}</rdf:li></rdf:Alt></dc:title>`,
        '</rdf:Description></rdf:RDF></x:xmpmeta>',
        '<?xpacket end="w"?>',
      ].join(''));
      internal.newObjectDeferredBegin(metadataId, true);
      internal.write(`<< /Type /Metadata /Subtype /XML /Length ${xmp.length} >>`);
      internal.write('stream');
      internal.write(xmp);
      internal.write('endstream');
      internal.write('endobj');
    }
  });

  internal.events.subscribe('putCatalog', () => {
    internal.write(`/StructTreeRoot ${rootId} 0 R`, '/MarkInfo << /Marked true >>');
    if (metadataId) internal.write(`/Metadata ${metadataId} 0 R`);
  });

  const newNode = (role: PdfRole, opts: TagOptions = {}): Node => {
    const node: Node = { role, options: opts, kids: [] };
    stack[stack.length - 1].kids.push(node);
    return node;
  };
  const mark = (element: PdfElement, draw: () => void) => {
    const node = element as Node;
    const page = pageOf();
    const mcid = nextMcid.get(page) ?? 0;
    nextMcid.set(page, mcid + 1);
    const ref = { page, mcid };
    refs.push(ref);
    node.kids.push(ref);
    internal.write(`/${node.role === 'Figure' ? 'Figure' : node.role} << /MCID ${mcid} >> BDC`);
    try {
      draw();
    } finally {
      internal.write('EMC');
    }
  };

  return {
    tag(role, draw, alt) {
      const opts = typeof alt === 'string' ? { alt } : alt ?? {};
      mark(newNode(role, role === 'Figure' ? { ...opts, alt: opts.alt ?? '' } : opts), draw);
    },
    artifact(draw) {
      internal.write('/Artifact BMC');
      try {
        draw();
      } finally {
        internal.write('EMC');
      }
    },
    element: (role, opts) => newNode(role, opts),
    mark,
    open(element) {
      stack.push(element as Node);
    },
    close() {
      if (stack.length > 1) stack.pop();
    },
    deletePage(page) {
      pdf.deletePage(page);
      for (const ref of refs) {
        if (ref.page === page) ref.page = 0;
        else if (ref.page > page) ref.page--;
      }
      const shifted = new Map<number, number>();
      for (const [p, n] of nextMcid) if (p !== page) shifted.set(p > page ? p - 1 : p, n);
      nextMcid.clear();
      for (const [p, n] of shifted) nextMcid.set(p, n);
    },
  };
}
