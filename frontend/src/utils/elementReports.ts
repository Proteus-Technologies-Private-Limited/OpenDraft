/**
 * Two reports for Tools → Analytics → Reports that read the script element by
 * element:
 *  - Element Report: every element in order, with its scene, its type and —
 *    where the format numbers it — its element number, so a podcast's lines or
 *    a comic's panels can be checked or handed on by number.
 *  - Text Report: each scene's text in reading order, as one cell, for pasting
 *    into a translation or subtitling sheet.
 * Both read the script as it prints: pending suggestions are left out, as the
 * exporters leave them out.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import type { ReportInput } from './scriptReports';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { elementIdOf } from './pageBreaks';
import { elementNumberOf, withElementNumbers } from './elementNumbers';
import { elementLabel } from '../editor/elementLabels';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { t } from '../i18n';

/** Wrappers whose children are the elements: dual dialogue, and a two-column AV script's rows and cells (video, then audio). */
export const CONTAINERS: ReadonlySet<string> = new Set(['dualDialogue', 'dualDialogueColumn', 'avBlock', 'avRow', 'avCell']);

interface ReportElement {
  scene: string;
  elementId: string;
  label: string;
  number: string | null;
  text: string;
}

/** The script's elements in reading order, each with the scene it is in ('' before the first). */
function scriptElements(doc: JSONContent): ReportElement[] {
  const numbered = withElementNumbers(withoutSuggestionsJSON(doc), { visible: true, sceneNumbersVisible: true });
  const out: ReportElement[] = [];
  let scene = '';
  let scenes = 0;
  const visit = (node: JSONContent) => {
    const type = node.type || 'general';
    if (CONTAINERS.has(type)) { (node.content ?? []).forEach(visit); return; }
    const text = jsonBlockText(node).replace(/\s+/g, ' ').trim();
    if (type === 'sceneHeading' && text) {
      scenes++;
      const n = node.attrs?.sceneNumber;
      scene = n != null && String(n).trim() ? String(n) : String(scenes);
    }
    if (!text) return;
    const elementId = elementIdOf({ type, attrs: node.attrs });
    const custom = type === 'customElement' && typeof node.attrs?.customLabel === 'string' ? node.attrs.customLabel : undefined;
    out.push({ scene, elementId, label: elementLabel(elementId, custom || elementId), number: elementNumberOf(node), text });
  };
  for (const node of numbered.content ?? []) {
    const type = node.type || '';
    if (type === 'titlePage' || isNonPrintingType(type)) continue;
    visit(node);
  }
  return out;
}

export function elementReport(input: ReportInput): ReportTable {
  const elements = scriptElements(input.doc);
  const numbered = elements.some((e) => e.number);
  const counts = new Map<string, number>();
  for (const e of elements) counts.set(e.label, (counts.get(e.label) ?? 0) + 1);
  return {
    title: t('messages:reports.elements.label'),
    summary: [...counts].sort((a, b) => b[1] - a[1]).map(([label, n]) => `${label}: ${n}`).join(' · '),
    columns: [
      t('messages:reports.elements.columns.order'),
      ...(numbered ? [t('messages:reports.elements.columns.number')] : []),
      t('messages:reports.elements.columns.scene'),
      t('messages:reports.elements.columns.element'),
      t('messages:reports.elements.columns.text'),
    ],
    rows: elements.map((e, i) => [i + 1, ...(numbered ? [e.number ?? ''] : []), e.scene, e.label, e.text]),
    repeatColumns: numbered ? 2 : 1,
  };
}

export function textReport(input: ReportInput): ReportTable {
  const scenes: Array<{ scene: string; heading: string; lines: string[] }> = [];
  for (const e of scriptElements(input.doc)) {
    if (e.elementId === 'sceneHeading') { scenes.push({ scene: e.scene, heading: e.text, lines: [] }); continue; }
    if (!scenes.length || scenes[scenes.length - 1].scene !== e.scene) scenes.push({ scene: e.scene, heading: '', lines: [] });
    scenes[scenes.length - 1].lines.push(e.text);
  }
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  return {
    title: t('messages:reports.text.label'),
    summary: t('messages:reports.count.scene', { count: scenes.filter((s) => s.heading).length }),
    columns: [
      t('messages:reports.elements.columns.scene'),
      t('messages:reports.text.columns.heading'),
      t('messages:reports.text.columns.words'),
      t('messages:reports.elements.columns.text'),
    ],
    rows: scenes.map((s) => [s.scene, s.heading, s.lines.reduce((n, l) => n + words(l), 0), s.lines.join('\n')]),
    repeatColumns: 2,
  };
}
