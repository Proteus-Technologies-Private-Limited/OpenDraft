/**
 * Word export and import of a speech beside its name (issue #481,
 * utils/speechBeside): a one-row, two-cell table — the name on the left, the
 * speech on the right — which reads back as Character and Dialogue, never as
 * dual dialogue.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DOMParser as XmlDOMParser } from '@xmldom/xmldom';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import type { FormattingTemplate } from '../stores/formattingTypes';

const saved = vi.hoisted(() => ({ bytes: null as Uint8Array | null }));
vi.mock('./fileOps', () => ({
  saveFile: async (data: Uint8Array) => {
    saved.bytes = data;
    return true;
  },
}));

import { exportDocx } from './docxExporter';
import { parseDocx } from './docxImporter';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';

beforeAll(() => {
  Object.assign(globalThis, { DOMParser: XmlDOMParser });
});
afterEach(() => useFormattingTemplateStore.setState({ templates: [], activeTemplateId: null }));

function useMalayalam(speechBeside = true): void {
  const std = INDUSTRY_STANDARD_TEMPLATE;
  const template: FormattingTemplate = {
    ...std,
    id: 'test-malayalam',
    category: 'user',
    rules: {
      ...std.rules,
      character: { ...std.rules.character, leftIndent: 1.5, rightIndent: 4.0, textAlign: 'right', speechBeside },
      parenthetical: { ...std.rules.parenthetical, leftIndent: 4.2, rightIndent: 7.0, marginTop: 0 },
      dialogue: { ...std.rules.dialogue, leftIndent: 4.2, rightIndent: 7.5, marginTop: 0 },
    },
  };
  useFormattingTemplateStore.setState({ templates: [template], activeTemplateId: template.id });
}

const block = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const script = (): JSONContent => ({
  type: 'doc',
  content: [
    block('sceneHeading', 'INT. RESORT - DAY'),
    block('action', 'The sea, through the window.'),
    block('character', 'ഡെന്നി'),
    block('dialogue', 'സമയമെത്രയായടാ?'),
    block('character', 'PRIYALAL'),
    block('parenthetical', '(looking at the sea)'),
    block('dialogue', 'However long it takes.'),
  ],
});

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
async function exported(source: JSONContent) {
  await exportDocx(source, 'Beside', DEFAULT_PAGE_LAYOUT);
  const bytes = saved.bytes!;
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string');
  const dom = new XmlDOMParser().parseFromString(xml, 'application/xml') as unknown as Document;
  const tables = Array.from(dom.getElementsByTagNameNS(W, 'tbl'));
  return { bytes, tables };
}

describe('DOCX speech beside the name', () => {
  it('writes each speech as a name | speech table', async () => {
    useMalayalam();
    const { tables } = await exported(script());
    expect(tables).toHaveLength(2);
    const cells = (table: Element) => Array.from(table.getElementsByTagNameNS(W, 'tc'));
    expect(cells(tables[0])[0].textContent).toBe('ഡെന്നി');
    expect(cells(tables[0])[1].textContent).toBe('സമയമെത്രയായടാ?');
    expect(cells(tables[1])[0].textContent).toBe('PRIYALAL');
    // The parenthetical and the dialogue under it share the right-hand cell.
    expect(cells(tables[1])[1].textContent).toBe('(looking at the sea)However long it takes.');
  });

  it('reads it back as Character then Dialogue, not dual dialogue', async () => {
    useMalayalam();
    const { bytes } = await exported(script());
    const imported = await parseDocx(bytes.slice().buffer as ArrayBuffer);
    const types = (imported.doc.content ?? []).map((n) => n.type);
    expect(types).not.toContain('dualDialogue');
    expect(types).toEqual(['sceneHeading', 'action', 'character', 'dialogue', 'character', 'parenthetical', 'dialogue']);
  });

  it('writes no table for a template without it', async () => {
    useMalayalam(false);
    const { tables } = await exported(script());
    expect(tables).toHaveLength(0);
  });
});
