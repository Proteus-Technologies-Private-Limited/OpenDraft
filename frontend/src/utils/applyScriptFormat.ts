/**
 * Applies a script-format template to the editor: sets the active formatting
 * template (so CSS, toolbar elements, and pagination hints update) and seeds
 * the document with the template's starter content.
 *
 * Used by the New Screenplay flow after the user picks a format. The id may
 * name a built-in format or one of the writer's own templates — callers must
 * have awaited `ensureTemplatesLoaded()` for the latter to resolve.
 */

import { withFreshSceneIds } from './branches';
import type { Editor } from '@tiptap/react';
import { findTemplate, useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_ID, type FormattingTemplate, type StarterNode } from '../stores/formattingTypes';
import { DEFAULT_PAGE_LAYOUT, useEditorStore, type PageLayout } from '../stores/editorStore';

const DEFAULT_DOC = {
  type: 'doc',
  content: [{ type: 'sceneHeading', content: [] as unknown[] }],
};

export function applyScriptFormat(editor: Editor | null, templateId: string): void {
  if (!editor || editor.isDestroyed) return;

  const tpl = findTemplate(templateId);
  if (!tpl && templateId !== INDUSTRY_STANDARD_ID) {
    // Nothing answers to the id — a template deleted on another device, or one
    // asked for before its storage had loaded. Industry Standard is the honest
    // fallback, but say so rather than leaving the writer to wonder why their
    // format did not take.
    console.warn('[applyScriptFormat] unknown template id, using Industry Standard', templateId);
  }
  // Industry Standard is the implicit default — store represents it as null.
  const idForStore = tpl && templateId !== INDUSTRY_STANDARD_ID ? templateId : null;
  const previous = useFormattingTemplateStore.getState().getActiveTemplate();
  useFormattingTemplateStore.getState().setActiveTemplateId(idForStore);
  adoptTemplatePageLayout(tpl, previous);
  adoptTemplateSceneNumbers(tpl);

  // Tiptap's setContent has a tightly-typed signature; the prior inline call site
  // in MenuBar uses the same shape, but extracted into a helper TS narrows it. Cast
  // to `any` at the boundary — Tiptap accepts JSONContent shapes at runtime.
  if (tpl?.starterDocument && tpl.starterDocument.length > 0) {
    try {
      editor.commands.setContent(
        { type: 'doc', content: withFreshSceneIds(tpl.starterDocument) } as unknown as Parameters<Editor['commands']['setContent']>[0],
        true,
      );
      return;
    } catch (err) {
      console.warn('[applyScriptFormat] failed to seed starter document', err);
    }
  }
  editor.commands.setContent(DEFAULT_DOC as unknown as Parameters<Editor['commands']['setContent']>[0], true);
}

/**
 * Put a format's starting outline into the empty script that is already open.
 *
 * The change is announced as an edit (the `true`): the Navigator's scene list,
 * scene numbers and autosave all listen for one, and without it the Scenes
 * panel went on saying "No scenes yet" beside a script full of headings.
 */
export function seedStarterDocument(editor: Editor, starter: StarterNode[]): void {
  editor.chain().focus()
    .setContent({ type: 'doc', content: withFreshSceneIds(starter) as unknown as Record<string, unknown>[] }, true)
    .run();
}

/**
 * A new script in a format that letters its scenes starts lettered, and one
 * whose format shows scene numbers starts with them showing. The settings are
 * the script's from here on, so a format change never renumbers it.
 */
export function adoptTemplateSceneNumbers(tpl: Pick<FormattingTemplate, 'sceneLetters' | 'sceneNumbers'> | null | undefined): void {
  const store = useEditorStore.getState();
  store.setSceneLetters(tpl?.sceneLetters === true);
  if (tpl?.sceneNumbers) store.setSceneNumbersVisible(true);
}

/**
 * Give a script that is starting on `tpl` the page settings the format brings
 * with it — a stage play's (Cont.) and act-scene-page header. Only for a new or
 * empty script: the page settings are the document's, and a format applied to
 * a script with content restyles it without touching them.
 *
 * Settings the `previous` format brought and the writer left as they were go
 * back to the defaults, so a play's (Cont.), header and scene breaks never carry
 * into a script in another format. Everything else stays the writer's.
 */
export function adoptTemplatePageLayout(
  tpl: Pick<FormattingTemplate, 'pageLayout'> | null | undefined,
  previous: Pick<FormattingTemplate, 'pageLayout'> | null | undefined,
): void {
  const store = useEditorStore.getState();
  const next: Record<string, unknown> = { ...store.pageLayout };
  const current = store.pageLayout as unknown as Record<string, unknown>;
  const defaults = DEFAULT_PAGE_LAYOUT as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(previous?.pageLayout ?? {})) {
    if (JSON.stringify(current[key]) !== JSON.stringify(value)) continue;
    if (key in defaults) next[key] = defaults[key];
    else delete next[key];
  }
  store.setPageLayout({ ...(next as unknown as PageLayout), ...(tpl?.pageLayout ?? {}) });
}
