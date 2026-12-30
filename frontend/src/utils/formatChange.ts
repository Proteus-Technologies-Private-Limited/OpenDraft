/**
 * Applying a format to a script with content, and taking it back.
 *
 * A format lives in the template store, not in the document, so the editor's
 * Undo has never reached a format switch. `applyFormatChange` remembers what it
 * replaced and returns an undo that restores both the format and — if nothing
 * has been typed since — the document as it was before any conflict fixes or
 * act breaks went in.
 */

import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { INDUSTRY_STANDARD_ID } from '../stores/formattingTypes';
import { useFormattingTemplateStore, applyDocumentTemplate } from '../stores/formattingTemplateStore';
import { resolveTemplateConflicts } from './templateConflicts';
import type { TemplateConflicts } from './templateConflicts';
import { insertActBreaks, scriptScenes } from './actStructure';
import type { ActOutline, ActPlanEntry, ScriptScenes } from './actStructure';
import { scriptmentToScript } from './scriptment';
import type { ScriptmentPlan } from './scriptment';
import { resolveFootnotes, useEditorStore } from '../stores/editorStore';
import { activeTimingOptions, computeSceneTiming } from './scriptTiming';

interface FormatState {
  activeTemplateId: string | null;
  documentTemplate: FormattingTemplate | null;
  unreadableTemplateSnapshot: unknown;
}

export interface FormatChangeRequest {
  template: FormattingTemplate;
  /** True when `template` is the script's own saved copy rather than a library format. */
  isDocumentTemplate: boolean;
  /** Conflict fixes to make first, or null to leave the elements as they are. */
  conflicts: TemplateConflicts | null;
  /** Act breaks to add afterwards, or null for none. */
  acts: { plan: ActPlanEntry[]; outline: ActOutline } | null;
  /** What becomes of a scriptment's prose and run-on speech, or absent to leave them. */
  scriptment?: ScriptmentPlan | null;
  /** Whether notes that do not print go into Final Draft files, or absent to leave the script's setting. */
  notesInFdx?: boolean;
}

export type FormatChangeResult =
  /** `scriptmentFailed`: the format changed, but the prose is as it was. */
  | { ok: true; actsAdded: boolean; scriptmentFailed: boolean; undo: () => UndoOutcome }
  | { ok: false; reason: 'invalidDocumentTemplate' };

/**
 * 'full': format and text restored. 'formatOnly': the script was edited since,
 * so its text was kept. 'stale': another script was opened, or the format was
 * changed again, so nothing was undone. 'unavailable': already used.
 */
export type UndoOutcome = 'full' | 'formatOnly' | 'stale' | 'unavailable';

function captureFormat(): FormatState {
  const s = useFormattingTemplateStore.getState();
  return {
    activeTemplateId: s.activeTemplateId,
    documentTemplate: s.documentTemplate,
    unreadableTemplateSnapshot: s.unreadableTemplateSnapshot,
  };
}

function sameFormatState(a: FormatState, b: FormatState): boolean {
  return a.activeTemplateId === b.activeTemplateId
    && a.documentTemplate === b.documentTemplate
    && a.unreadableTemplateSnapshot === b.unreadableTemplateSnapshot;
}

/**
 * Is `current` still the script the change was made to? The editor is reused
 * when another script is opened, so the document alone can't say. Edits share
 * structure: typing rebuilds the block typed in and keeps the other top-level
 * nodes as the same objects. A script loaded in its place shares none of them.
 */
function sameScript(current: PMNode, after: PMNode): boolean {
  if (current === after || after.childCount === 0) return true;
  const kept = new Set<PMNode>();
  after.forEach((node) => { kept.add(node); });
  let shared = false;
  current.forEach((node) => { if (kept.has(node)) shared = true; });
  return shared;
}

const notesGoInFdx = () => !!resolveFootnotes(useEditorStore.getState().pageLayout).nonPrintingInFdx;
function setNotesGoInFdx(include: boolean) {
  const { pageLayout, setPageLayout } = useEditorStore.getState();
  if (notesGoInFdx() === include) return;
  const footnotes = { ...resolveFootnotes(pageLayout), nonPrintingInFdx: include };
  setPageLayout({ ...pageLayout, footnotes: resolveFootnotes({ ...pageLayout, footnotes }) });
}

function restoreFormat(state: FormatState) {
  useFormattingTemplateStore.setState({
    activeTemplateId: state.activeTemplateId,
    documentTemplate: state.documentTemplate,
    unreadableTemplateSnapshot: state.unreadableTemplateSnapshot,
  });
}

/** Make `template` the script's format, the way the format dialog always has. */
export function setFormat(template: FormattingTemplate, isDocumentTemplate: boolean): boolean {
  const store = useFormattingTemplateStore.getState();
  if (isDocumentTemplate) return applyDocumentTemplate(template);
  store.setActiveTemplateId(template.id === INDUSTRY_STANDARD_ID ? null : template.id);
  return true;
}

export function applyFormatChange(editor: Editor | null, request: FormatChangeRequest): FormatChangeResult {
  const previousFormat = captureFormat();
  const live = editor && !editor.isDestroyed ? editor : null;
  const docBefore: PMNode | null = live ? live.state.doc : null;
  // The act plan's scene numbers were counted in the script as it stood.
  const planBasis = live && request.acts ? (live.state.doc.toJSON() as JSONContent) : undefined;

  if (live && request.conflicts) {
    try {
      resolveTemplateConflicts(live, request.template, request.conflicts);
    } catch (err) {
      console.error('[formatChange] could not resolve template conflicts', err);
    }
  }

  if (!setFormat(request.template, request.isDocumentTemplate)) {
    // Nothing of the new format took; put back any conflict fixes as well.
    if (live && docBefore && !live.state.doc.eq(docBefore)) replaceDoc(live, docBefore);
    restoreFormat(previousFormat);
    return { ok: false, reason: 'invalidDocumentTemplate' };
  }

  let actsAdded = false;
  if (live && request.acts) {
    try {
      actsAdded = insertActBreaks(live, request.acts.plan, request.acts.outline, planBasis);
    } catch (err) {
      console.error('[formatChange] could not insert act breaks', err);
    }
  }

  // Last: the act plan counts top-level lines, and this adds some.
  let scriptmentFailed = false;
  if (live && request.scriptment) {
    try {
      scriptmentToScript(live, request.scriptment);
    } catch (err) {
      console.error('[formatChange] could not turn the scriptment into script elements', err);
      scriptmentFailed = true;
    }
  }

  const notesInFdxBefore = notesGoInFdx();
  if (request.notesInFdx !== undefined && !scriptmentFailed) setNotesGoInFdx(request.notesInFdx);
  const notesInFdxAfter = notesGoInFdx();

  const docAfter: PMNode | null = live ? live.state.doc : null;
  const formatAfter = captureFormat();
  let used = false;
  const undo = (): UndoOutcome => {
    if (used) return 'unavailable';
    used = true;
    // The format store and the editor both outlive a script: undoing after
    // another script was opened (or the format changed again) would put the
    // old format on the wrong script, so it is refused.
    if (!sameFormatState(captureFormat(), formatAfter)) return 'stale';
    if (live && (live.isDestroyed || (docAfter && !sameScript(live.state.doc, docAfter)))) return 'stale';
    restoreFormat(previousFormat);
    // Unless the writer has changed it again since.
    const restoreNotesInFdx = () => { if (notesGoInFdx() === notesInFdxAfter) setNotesGoInFdx(notesInFdxBefore); };
    if (!live || !docBefore || !docAfter || docAfter.eq(docBefore)) {
      restoreNotesInFdx();
      return 'full';
    }
    // Only when the script is exactly as the change left it: undoing over the
    // writer's later typing would throw that typing away.
    if (!live.state.doc.eq(docAfter)) return 'formatOnly';
    replaceDoc(live, docBefore);
    restoreNotesInFdx();
    return 'full';
  };
  return { ok: true, actsAdded, scriptmentFailed, undo };
}

/**
 * The scenes an act may open on, with page estimates from the same measure
 * the runtime display uses — at one minute a page and no pacing, so seconds
 * read straight as pages.
 */
export function scenesForActs(json: JSONContent): ScriptScenes {
  let pages: number[] | undefined;
  try {
    const timing = computeSceneTiming(json, { ...activeTimingOptions(), pageTimeSeconds: 60, pacingMultiplier: 1 });
    pages = timing.scenes.map((s) => s.autoEstimateSeconds / 60);
  } catch (err) {
    console.warn('[formatChange] could not estimate scene lengths; dividing by scene count', err);
  }
  return scriptScenes(json, pages);
}

/** Put a whole document back as one undoable step that collaborators receive. */
function replaceDoc(editor: Editor, doc: PMNode) {
  try {
    const { state } = editor;
    const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content);
    editor.view.dispatch(tr);
  } catch (err) {
    console.error('[formatChange] could not restore the document', err);
  }
}
