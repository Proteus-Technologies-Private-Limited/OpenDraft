/**
 * The Outline and the Beat Board as documents to hand round: File → Export →
 * Outline… and Beat Board….
 *
 * Each export is a list of parts the writer can pick from — an act or a
 * section of the outline, a column of the board — and each part a list of
 * blocks. The same blocks become Markdown, for a shared document or a Git
 * review, and a screenplay document that the PDF exporter prints, so the
 * handout gets the script's own typeface, page size and every script the
 * exporter can write.
 */
import type { JSONContent } from '@tiptap/react';
import type { BeatColumn, BeatInfo } from '../stores/editorStore';
import { computeScriptStructure, type StructureScene, type StructureSection } from './scriptStructure';
import { sceneUidOf } from './beatScenes';
import { singleLine } from './nodeText';
import { t } from '../i18n';

export type StoryBlock =
  /** A part's title, or a sequence or sub-section inside it. Level 1 is a part. */
  | { type: 'heading'; level: number; text: string }
  | { type: 'text'; text: string }
  /** `sceneIndex`: the scene's place among the script's scene headings, empty ones included. */
  | { type: 'scene'; number: string; heading: string; synopsis: string; sceneIndex: number }
  | { type: 'beat'; title: string; description: string; scenes: string[] };

export interface StoryPart {
  key: string;
  label: string;
  blocks: StoryBlock[];
}

export type OutlineGrouping = 'acts' | 'sections' | 'scenes';

interface OutlineScene {
  number: string;
  synopsis: string;
}

/** The scenes of a script by their place, numbered as the editor numbers them. */
function outlineScenes(doc: JSONContent): OutlineScene[] {
  return (doc.content ?? [])
    .filter((node) => node.type === 'sceneHeading')
    .map((node, index) => ({
      number: node.attrs?.sceneNumber != null && String(node.attrs.sceneNumber).trim()
        ? String(node.attrs.sceneNumber)
        : String(index + 1),
      synopsis: singleLine(String(node.attrs?.synopsis ?? '')).trim(),
    }));
}

/** Which groupings the script has, the first being the one to offer first. */
export function outlineGroupings(doc: JSONContent): OutlineGrouping[] {
  const structure = computeScriptStructure(doc);
  const out: OutlineGrouping[] = [];
  if (structure.acts.some((act) => act.actNumber > 0)) out.push('acts');
  if (structure.sections.length > 0) out.push('sections');
  out.push('scenes');
  return out;
}

/** The outline in script order, as acts, as sections, or as one list of scenes. */
export function outlineParts(doc: JSONContent, grouping: OutlineGrouping): StoryPart[] {
  const structure = computeScriptStructure(doc);
  const info = outlineScenes(doc);
  const sceneBlock = (scene: StructureScene): StoryBlock[] => {
    const heading = scene.heading.trim();
    if (!heading) return [];
    const { number, synopsis } = info[scene.sceneIndex];
    return [{ type: 'scene', number, heading, synopsis, sceneIndex: scene.sceneIndex }];
  };

  if (grouping === 'acts') {
    return structure.acts
      .filter((act) => act.actNumber > 0 || act.scenes.length > 0)
      .map((act, i) => {
        const label = act.actNumber > 0 ? act.customName || act.actName : t('story:export.beforeFirstAct');
        const blocks: StoryBlock[] = [{ type: 'heading', level: 1, text: label }];
        let sequence: string | null = null;
        for (const scene of act.scenes) {
          if (!scene.heading.trim()) continue;
          if (scene.sequenceId && scene.sequenceId !== sequence) {
            // i18n-ignore: the name stored on the scene when it had none
            blocks.push({ type: 'heading', level: 2, text: scene.sequenceName || 'Untitled Sequence' });
          }
          sequence = scene.sequenceId;
          blocks.push(...sceneBlock(scene));
        }
        return { key: `act:${i}`, label, blocks };
      });
  }

  if (grouping === 'sections') {
    const parts: StoryPart[] = [];
    const inSections = new Set<number>();
    const walk = (section: StructureSection, level: number, blocks: StoryBlock[]) => {
      blocks.push({ type: 'heading', level, text: section.title || t('story:outline.untitledSection') });
      if (section.synopsis.trim()) blocks.push({ type: 'text', text: section.synopsis.trim() });
      for (const scene of section.scenes) {
        inSections.add(scene.sceneIndex);
        blocks.push(...sceneBlock(scene));
      }
      for (const child of section.children) walk(child, level + 1, blocks);
    };
    structure.sections.forEach((section, i) => {
      const blocks: StoryBlock[] = [];
      walk(section, 1, blocks);
      parts.push({ key: `section:${i}`, label: section.title || t('story:outline.untitledSection'), blocks });
    });
    const before = structure.acts.flatMap((act) => act.scenes)
      .filter((scene) => !inSections.has(scene.sceneIndex))
      .sort((a, b) => a.sceneIndex - b.sceneIndex);
    if (before.length > 0) {
      const label = t('story:export.outsideSections');
      parts.unshift({ key: 'section:none', label, blocks: [{ type: 'heading', level: 1, text: label }, ...before.flatMap(sceneBlock)] });
    }
    return parts;
  }

  const scenes = structure.acts.flatMap((act) => act.scenes).sort((a, b) => a.sceneIndex - b.sceneIndex);
  const label = t('story:export.allScenes');
  return [{ key: 'scenes', label, blocks: scenes.flatMap(sceneBlock) }];
}

/** A scene a beat can name: its id and the number it prints with. */
export interface NumberedScene {
  uid: string | null;
  number: string;
}

/** The scenes of a script by their stable ids, as the Beat Board links them. */
export function numberedScenes(doc: JSONContent): NumberedScene[] {
  const seen = new Set<string>();
  return (doc.content ?? [])
    .filter((node) => node.type === 'sceneHeading')
    .map((node, index) => {
      let uid = sceneUidOf(node.attrs);
      if (uid && seen.has(uid)) uid = null;
      if (uid) seen.add(uid);
      const number = node.attrs?.sceneNumber != null && String(node.attrs.sceneNumber).trim()
        ? String(node.attrs.sceneNumber)
        : String(index + 1);
      return { uid, number };
    });
}

/** The Beat Board, column by column and card by card, as it is laid out. */
export function beatBoardParts(columns: BeatColumn[], beats: BeatInfo[], scenes: NumberedScene[]): StoryPart[] {
  const numberOf = new Map(scenes.filter((s) => s.uid).map((s) => [s.uid as string, s.number]));
  return [...columns]
    .sort((a, b) => a.position - b.position)
    .map((column) => {
      const blocks: StoryBlock[] = [{ type: 'heading', level: 1, text: column.title }];
      for (const beat of beats.filter((b) => b.columnId === column.id).sort((a, b) => a.position - b.position)) {
        blocks.push({
          type: 'beat',
          title: beat.title.trim(),
          description: beat.description.trim(),
          scenes: (beat.sceneIds ?? []).map((id) => numberOf.get(id) ?? t('story:export.missingScene')),
        });
      }
      return { key: `column:${column.id}`, label: column.title, blocks };
    });
}

// ── Markdown ────────────────────────────────────────────────────────────────

/** Text as Markdown shows it: nothing the writer typed may turn into markup. */
export function markdownText(text: string): string {
  return text
    .replace(/[\\`*_[\]<>|~]/g, (c) => `\\${c}`)
    .replace(/^(\s*)([#+-])/gm, '$1\\$2')
    .replace(/^(\s*\d+)([.)])/gm, '$1\\$2');
}

/** Line breaks the writer typed, kept as Markdown hard breaks. */
const paragraph = (text: string) => markdownText(text).split(/\r?\n/).join('  \n');

/** The chosen parts as a Markdown document under `title`. */
export function storyMarkdown(title: string, parts: StoryPart[]): string {
  const out: string[] = [`# ${markdownText(title)}`];
  for (const part of parts) {
    for (const block of part.blocks) {
      if (block.type === 'heading') {
        out.push(`${'#'.repeat(Math.min(6, block.level + 1))} ${markdownText(block.text)}`);
      } else if (block.type === 'text') {
        out.push(paragraph(block.text));
      } else if (block.type === 'scene') {
        out.push(`**${markdownText(block.number)}.** ${markdownText(block.heading)}${block.synopsis ? `  \n${paragraph(block.synopsis)}` : ''}`);
      } else {
        const lines = [`**${markdownText(block.title || t('story:export.untitledBeat'))}**`];
        if (block.description) lines.push(paragraph(block.description));
        if (block.scenes.length > 0) {
          lines.push(`*${markdownText(t('story:export.linkedScenes', { scenes: block.scenes.join(', ') }))}*`);
        }
        out.push(lines.join('  \n'));
      }
    }
  }
  return `${out.join('\n\n')}\n`;
}

// ── PDF ─────────────────────────────────────────────────────────────────────

/** A General line, its typed line breaks kept as breaks. */
export const generalLine = (text: string, marks: string[] = []): JSONContent => ({
  type: 'general',
  content: text.split(/\r?\n/).flatMap((piece, i): JSONContent[] => [
    ...(i > 0 ? [{ type: 'hardBreak' }] : []),
    ...(piece ? [{ type: 'text', text: piece, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) }] : []),
  ]),
});
export const blankLine = (): JSONContent => ({ type: 'general', content: [] });

/**
 * The chosen parts as a document for the PDF exporter: plain General lines,
 * so every script format prints it the same way, with the scene headings
 * numbered as the script numbers them.
 */
export function storyDocument(title: string, parts: StoryPart[]): JSONContent {
  const content: JSONContent[] = [generalLine(title.toUpperCase(), ['bold'])];
  for (const part of parts) {
    for (const block of part.blocks) {
      content.push(blankLine());
      if (block.type === 'heading') {
        content.push(generalLine(block.level === 1 ? block.text.toUpperCase() : block.text, block.level === 1 ? ['bold', 'underline'] : ['bold']));
      } else if (block.type === 'text') {
        content.push(generalLine(block.text));
      } else if (block.type === 'scene') {
        content.push(generalLine(`${block.number}.  ${block.heading}`, ['bold']));
        if (block.synopsis) content.push(generalLine(block.synopsis));
      } else {
        content.push(generalLine(block.title || t('story:export.untitledBeat'), ['bold']));
        if (block.description) content.push(generalLine(block.description));
        if (block.scenes.length > 0) {
          content.push(generalLine(t('story:export.linkedScenes', { scenes: block.scenes.join(', ') }), ['italic']));
        }
      }
    }
  }
  return { type: 'doc', content };
}
