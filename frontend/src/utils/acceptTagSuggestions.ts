/** Turning suggested tags (utils/tagSuggestions) into tags on the open script. */
import type { Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as PMNode } from '@tiptap/pm/model';
import { useEditorStore } from '../stores/editorStore';
import { writerLanguage } from './documentLanguage';
import { scriptLanguage } from './pdfDocumentInfo';
import { findTagSuggestions } from './tagSuggestions';

/** Whether the English word lists apply: a language that is not clear is given the benefit of the doubt. */
export function scriptIsEnglish(doc: PMNode): boolean {
  const language = writerLanguage(null) ?? scriptLanguage(doc.textBetween(0, doc.content.size, '\n', '\n'));
  return !language || /^en\b/i.test(language);
}

/**
 * Tag every mention of the suggestions with these keys, as one step to undo.
 * They are looked for again first, so a script changed since the list was
 * drawn (by a collaborator, or a keystroke ago) is tagged where the words are
 * now. `categories` files some, by key, elsewhere than suggested. Returns how
 * many mentions were tagged.
 */
export function acceptTagSuggestions(editor: Editor, keys: string[], english: boolean, categories: Record<string, string> = {}): number {
  if (!editor.isEditable) return 0;
  const { tags, tagCategories, dismissedTagSuggestions: dismissed, addTag } = useEditorStore.getState();
  const wanted = new Set(keys);
  const { doc, schema } = editor.state;
  const tr = closeHistory(editor.state.tr);
  let count = 0;
  for (const s of findTagSuggestions({ doc, tags, tagCategories, dismissed, english })) {
    if (!wanted.has(s.key)) continue;
    const category = tagCategories.find((c) => c.id === (categories[s.key] ?? s.categoryId));
    if (!category) continue;
    const first = s.mentions[0];
    const same = tags.find((tag) => tag.categoryId === category.id && tag.name.trim().toLowerCase() === s.name.toLowerCase());
    const tagId = (category.id === s.categoryId ? s.tagId : undefined) ?? same?.id ?? addTag({
      categoryId: category.id, text: first.text, name: s.name, notes: '',
      sceneId: first.sceneIndex < 0 ? null : `scene-${first.sceneIndex}`, elementType: first.elementType,
    });
    const mark = schema.marks.productionTag.create({ tagId, categoryId: category.id, color: category.color });
    for (const m of s.mentions) tr.addMark(m.from, m.to, mark);
    count += s.mentions.length;
  }
  if (count) editor.view.dispatch(tr);
  return count;
}
