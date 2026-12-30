/** Local, deterministic checks. No model, network access, grading or edits. */
import { scenePlaceNumber } from './scenePlace';
import { lengthCheckOn } from './lengthTarget';
import type { Node as PmNode } from '@tiptap/pm/model';
import { collectNumberedElements } from '../editor/extensions/ElementNumbers';
import type { FormattingTemplate, PageRange } from '../stores/formattingTypes';
import { noteAnchors } from './noteAnchors';
import { assignElementNumbers, numberingRulesOf, type NumberingRules } from './elementNumbers';
import { numberingGroups } from './lockedElementNumbers';
import { isNonPrintingType } from './nonPrinting';
import { isTitlePageRuleId, TEXT_MESSAGE_ID } from '../stores/formattingTypes';
import { takeCharacters } from './textSegmentation';
import { readContentMarks } from './contentNotes';
import { isPaidOff, storyLinkLabel, storyLinks, type StoryLinkNote, type StorySeries } from './setupPayoff';
import { accessibilityFindings, type AccessibilityCheck, type AccessibilityInput } from './accessibilityHealth';
import { networkFindings, type NetworkCheck } from './networkLevel';
import type { NetworkLevel } from './scriptProfile';
import { actionLineFindings, type ActionLineCheck, type ActionLinesInput } from './actionLines';
import { talkingFindings, type TalkingCheck, type TalkingInput } from './talkingScenes';
import { similarNames, type SimilarNamesCheck, type SimilarNamesInput } from './similarNames';

export type HealthCheck = NetworkCheck | 'emptyScript' | 'emptyScene' | 'duplicateScene' | 'duplicateElement'
  | 'emptyCue' | 'missingDialogue' | 'orphanDialogue' | 'orphanParenthetical' | 'openNote'
  | 'unpaidSetup' | 'payoffWithoutSetup' | 'payoffBeforeSetup' | 'tooShort' | 'tooLong' | AccessibilityCheck | SimilarNamesCheck | ActionLineCheck | TalkingCheck;

export interface HealthFinding {
  check: HealthCheck;
  /** A text selection in this exact immutable document; null for lost anchors. */
  position: number | null;
  scene: string | null;
  sceneNumber?: string | null;
  excerpt: string;
  reference?: string;
  noteId?: string;
  /** For cableLanguage: how many strong words the whole script has. */
  total?: number;
  /** For tooShort/tooLong: the script's pages and the format's expected range. */
  length?: ScriptLength;
  /** For the similar names checks: the names, in the order they first speak. */
  names?: string[];
  /** For manyImages: about how many images the paragraph holds. */
  images?: number;
  /** For longSpeech: its lines of dialogue. */
  lines?: number;
  /** For talkingScene: its length, to a tenth of a page. */
  pages?: number;
}

export interface ScriptLength extends PageRange {
  pages: number;
}

export interface HealthNote extends StoryLinkNote {
  resolved?: boolean;
  replies?: readonly { content?: string }[];
  assignee?: string;
  contentMarks?: readonly string[];
}

export interface HealthOptions {
  numbering: NumberingRules;
  sceneNumbersVisible: boolean;
  /** Only enable cue/dialogue checks when the format uses that Enter flow. */
  dialogueChecks: boolean;
  notes: readonly HealthNote[];
  /** The project's other scripts, whose payoffs count for this one's setups;
   *  null while they are being read, when no setup is called unpaid yet. */
  series?: StorySeries | null;
  /** Checked only when the format names a page range. */
  length?: ScriptLength;
  /** The accessibility checks' view of the rest of the project; absent = those checks are off. */
  accessibility?: AccessibilityInput;
  /** Where the script is meant to air, for the network standards check; absent = that check is off. The caller decides. */
  networkLevel?: NetworkLevel;
  /** The characters' profiles, for the similar names check; absent = that check is off. */
  similarNames?: SimilarNamesInput;
  /** For the check of how the action is written; absent = that check is off. English screen formats only; the caller decides. */
  actionLines?: ActionLinesInput;
  /** For the check for long speeches and talking scenes; absent = that check is off. Screen formats only; the caller decides. */
  talkingScenes?: TalkingInput;
}

export function healthOptionsForFormat(
  rules: FormattingTemplate['rules'], sceneNumbersVisible: boolean, notes: readonly HealthNote[],
  length?: ScriptLength,
): HealthOptions {
  return { numbering: numberingRulesOf(rules), sceneNumbersVisible, notes, length,
    dialogueChecks: !!rules.character?.enabled && !!rules.dialogue?.enabled && rules.character.nextOnEnter === 'dialogue' };
}

export function scriptLengthFor(template: Pick<FormattingTemplate, 'lengthTarget'>, pages: number): ScriptLength | undefined {
  const range = template.lengthTarget;
  if (!lengthCheckOn(range)) return undefined;
  const { minPages, maxPages, looseMinPages, looseMaxPages } = range;
  return { minPages, maxPages, ...(looseMaxPages !== undefined ? { looseMinPages, looseMaxPages } : {}), pages };
}

const excerpt = (text: string) => {
  const normalized = text.replace(/\s+/gu, ' ').trim();
  return takeCharacters(normalized, 180);
};
const ignored = (type: string) => type === 'titlePage' || isNonPrintingType(type) || isTitlePageRuleId(type);

export function analyzeScriptHealth(doc: PmNode, options: HealthOptions): HealthFinding[] {
  const findings: HealthFinding[] = [];
  const found = collectNumberedElements(doc);
  const scenes = new Map<number, string | null>();
  const sceneScopes = new Map<number, number>();
  const sceneNumbers = new Map<number, string | null>();
  let currentNumber: string | null = null;
  let namedSceneOrdinal = 0;
  let currentScene: string | null = null;
  let sceneOrdinal = 0;
  found.forEach((block, index) => {
    if (block.node.type.name === 'sceneHeading') {
      currentScene = excerpt(block.node.textContent) || null;
      sceneOrdinal++;
      if (currentScene) namedSceneOrdinal++;
      const stored = block.node.attrs.sceneNumber;
      currentNumber = stored != null && String(stored).trim() ? String(stored) : currentScene ? scenePlaceNumber(namedSceneOrdinal - 1) : null;
    }
    scenes.set(index, currentScene);
    sceneNumbers.set(index, currentNumber);
    sceneScopes.set(index, sceneOrdinal);
  });
  const indexAt = (position: number | null) => {
    let index = -1;
    if (position !== null) {
      let low = 0, high = found.length - 1;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        if (found[mid].from <= position) { index = mid; low = mid + 1; }
        else high = mid - 1;
      }
    }
    return index;
  };
  const addBlock = (index: number, check: HealthCheck, reference?: string) => {
    const block = found[index];
    findings.push({ check, reference, position: block.from + 1,
      scene: scenes.get(index) ?? null, excerpt: excerpt(block.node.textContent) });
  };

  // Compare full labels within the same counter/reset scope, including countWith.
  // Unconfigured imported references are compared per element type and scene:
  // without a counter definition, there is no basis for assuming global scope.
  const items = found.map((block) => block.item);
  const labels = assignElementNumbers(items, options.numbering, { sceneNumbersVisible: options.sceneNumbersVisible });
  const groups = numberingGroups(items, options.numbering);
  const imported = new Map<string, number[]>();
  found.forEach((block, index) => {
    if (options.numbering[block.item.elementId] || !block.item.number) return;
    const key = JSON.stringify([block.item.elementId, sceneScopes.get(index)]);
    const group = imported.get(key) ?? [];
    group.push(index);
    imported.set(key, group);
  });
  const duplicates = (indices: number[], labelAt: (index: number) => string | null, check: HealthCheck) => {
    const byLabel = new Map<string, number[]>();
    for (const index of indices) {
      const label = labelAt(index)?.trim();
      if (!label) continue;
      const key = label.toUpperCase();
      const same = byLabel.get(key) ?? [];
      same.push(index);
      byLabel.set(key, same);
    }
    for (const same of byLabel.values()) {
      if (same.length > 1) same.forEach((index) => addBlock(index, check, labelAt(index)!.trim()));
    }
  };
  for (const group of [...groups, ...imported.values()]) {
    duplicates(group, (index) => labels[index], 'duplicateElement');
  }
  const headings = found.flatMap((block, index) => block.node.type.name === 'sceneHeading' ? [index] : []);
  duplicates(headings, (index) => {
    const value: unknown = found[index].node.attrs.sceneNumber;
    return typeof value === 'string' ? value : null;
  }, 'duplicateScene');
  for (const index of headings) if (!found[index].node.textContent.trim()) addBlock(index, 'emptyScene');

  let printable = false;
  const anchors = noteAnchors(doc);
  doc.descendants((node) => {
    if (ignored(node.type.name)) return false;
    if (node.isText && node.textContent.trim()) printable = true;
    return true;
  });
  if (!printable) findings.push({ check: 'emptyScript', position: null, scene: null, excerpt: '' });
  const { length } = options;
  if (printable && length && (length.pages < length.minPages || length.pages > length.maxPages)) {
    findings.push({ check: length.pages < length.minPages ? 'tooShort' : 'tooLong', position: null, scene: null, excerpt: '', length });
  }

  // Each column is its own speech flow. Never carry a speaker across a scene,
  // act, action, AV body or the opposite column of a dual-dialogue container.
  if (options.dialogueChecks) {
    const scan = (parent: PmNode, contentStart: number, initialScene: string | null) => {
      let scene = initialScene;
      let cue: { node: PmNode; position: number } | null = null;
      let spoken = false;
      const flush = () => {
        if (cue && cue.node.textContent.trim() && !spoken) findings.push({ check: 'missingDialogue', position: cue.position,
          scene, excerpt: excerpt(cue.node.textContent) });
        cue = null;
        spoken = false;
      };
      parent.forEach((node, offset) => {
        const type = node.type.name;
        const position = contentStart + offset + 1;
        if (ignored(type) || (type === 'customElement' && node.attrs.customTypeId === 'stageDirection')) return;
        if (type === 'dualDialogue') {
          flush();
          node.forEach((column, columnOffset) => scan(column, position + columnOffset + 1, scene));
          return;
        }
        if (type === 'sceneHeading') {
          flush();
          scene = excerpt(node.textContent) || null;
          return;
        }
        if (type === 'character') {
          flush();
          cue = { node, position };
          if (!node.textContent.trim()) findings.push({ check: 'emptyCue', position, scene, excerpt: '' });
          return;
        }
        if (type === 'dialogue' || type === 'parenthetical') {
          if (!node.textContent.trim()) return;
          if (!cue) findings.push({ check: type === 'dialogue' ? 'orphanDialogue' : 'orphanParenthetical',
            position, scene, excerpt: excerpt(node.textContent) });
          if (type === 'dialogue' && cue) spoken = true;
          return;
        }
        // A text message under a cue is what that character says, in writing.
        if ((type === 'lyrics' || (type === 'customElement' && node.attrs.customTypeId === TEXT_MESSAGE_ID)) && cue) {
          if (node.textContent.trim()) spoken = true;
          return;
        }
        flush();
      });
      flush();
    };
    scan(doc, 0, null);
  }
  if (options.networkLevel) {
    for (const finding of networkFindings(doc, options.networkLevel)) {
      findings.push({ ...finding, scene: scenes.get(indexAt(finding.position)) ?? null, excerpt: excerpt(finding.excerpt) });
    }
  }
  if (options.accessibility) {
    for (const finding of accessibilityFindings(doc, options.accessibility, excerpt)) {
      findings.push({ ...finding, scene: scenes.get(indexAt(finding.position)) ?? null });
    }
  }
  if (options.similarNames) {
    for (const finding of similarNames(doc, options.similarNames)) {
      findings.push({ ...finding, scene: scenes.get(indexAt(finding.position)) ?? null, excerpt: '' });
    }
  }
  if (options.actionLines) {
    for (const { excerpt: sentence, ...finding } of actionLineFindings(doc, options.actionLines)) {
      findings.push({ ...finding, scene: scenes.get(indexAt(finding.position)) ?? null, excerpt: excerpt(sentence) });
    }
  }
  if (options.talkingScenes) {
    for (const { excerpt: said, ...finding } of talkingFindings(doc, options.talkingScenes)) {
      findings.push({ ...finding, scene: scenes.get(indexAt(finding.position)) ?? null, excerpt: excerpt(said) });
    }
  }
  const positionOf = (note: HealthNote) => anchors.get(note.id)?.position ?? null;
  const addNote = (note: HealthNote, check: HealthCheck, text: string, reference?: string) => {
    const position = positionOf(note);
    findings.push({ check, noteId: note.id, position, reference, scene: scenes.get(indexAt(position)) ?? null, excerpt: excerpt(text) });
  };
  // Setups and payoffs are story structure, not to-dos: they are checked by
  // their links whether resolved or not, and never reported as open notes.
  for (const note of options.notes) {
    if (note.resolved || note.storyRole) continue;
    // A content mark with nothing written or asked is a record, not a to-do.
    if (readContentMarks(note.contentMarks).length && !note.content.trim() && !note.replies?.length && !note.assignee) continue;
    addNote(note, 'openNote', note.content.trim() || (note.replies ?? []).map(reply => reply.content ?? '').join(' '));
  }
  const links = storyLinks(options.notes, options.series);
  for (const setup of links.setups) {
    const payoffs = links.payoffsOf.get(setup.id) ?? [];
    if (options.series !== null && !isPaidOff(links, setup.id)) addNote(setup, 'unpaidSetup', storyLinkLabel(setup));
    const setupAt = positionOf(setup);
    for (const payoff of payoffs) {
      const payoffAt = positionOf(payoff);
      if (setupAt !== null && payoffAt !== null && payoffAt < setupAt) {
        addNote(payoff, 'payoffBeforeSetup', storyLinkLabel(payoff), takeCharacters(storyLinkLabel(setup), 60));
      }
    }
  }
  for (const payoff of options.notes) {
    const setup = links.setupElsewhere.get(payoff.id);
    if (setup?.early) {
      addNote(payoff, 'payoffBeforeSetup', storyLinkLabel(payoff), `${takeCharacters(storyLinkLabel(setup.note), 60)} (${setup.title})`);
    }
  }
  for (const payoff of links.orphanPayoffs) addNote(payoff, 'payoffWithoutSetup', storyLinkLabel(payoff));
  for (const finding of findings) {
    finding.sceneNumber = sceneNumbers.get(indexAt(finding.position)) ?? null;
  }
  return findings.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));
}
