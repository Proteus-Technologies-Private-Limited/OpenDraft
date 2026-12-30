/**
 * Story questions: what the audience is left wondering, kept as Story Bible
 * entries of kind 'question'. Each has the writers' working answer, which can
 * be locked once it is settled, and the scenes that raise it, hint at it or
 * answer it, in the open script or across a series.
 *
 * A setup note marks words that pay off later (utils/setupPayoff), and "Who
 * knows this" what the characters know (utils/storyKnowledge). A question is
 * about what the audience knows.
 */
import type { ReportTable } from '../plugins/registry';
import type { BibleEntry, QuestionPart, QuestionScene, SceneRef } from './storyBible';
import {
  learnedAt, learnedLabel, placeLabel, type KnowledgeGroup, type KnowledgeScene, type KnowledgeScript, type LearnedAt,
} from './storyKnowledge';
import { t } from '../i18n';

/** A script, or a scene of it, to choose from a list. `value` is "script:scene", or "script:" for the whole of it. */
export interface SceneChoice {
  value: string;
  label: string;
}

/** Every scene of the scripts, and, for an entry a series shares, "Somewhere in" each script. */
export function sceneChoices(scripts: readonly KnowledgeScript[], shared: boolean): SceneChoice[] {
  return scripts.flatMap((script, s) => [
    ...(shared ? [{ value: `${s}:`, label: t('story:storyBible.knows.somewhere', { title: script.title }) }] : []),
    ...(script.scenes ?? []).map((_, i) => ({ value: `${s}:${i}`, label: placeLabel(scripts, s, i) })),
  ]);
}

/** The record to keep for a choice. */
export function sceneRefOf(
  value: string, scripts: readonly KnowledgeScript[], shared: boolean, sceneUid: (scene: KnowledgeScene) => string | null,
): SceneRef {
  const [script, scene] = value.split(':');
  const target = scripts[Number(script)];
  const at = scene ? target.scenes?.[Number(scene)] : undefined;
  const uid = at ? sceneUid(at) : null;
  return {
    ...(shared ? { ...(target.id ? { scriptId: target.id } : {}), script: target.title } : {}),
    ...(at ? { ...(uid ? { sceneUid: uid } : {}), number: at.number, heading: at.heading } : {}),
  };
}

export interface PlacedScene {
  scene: QuestionScene;
  at: LearnedAt;
}

/** Whether one place is before another. Two places are not compared when either's scene is not known. */
function isBefore(a: LearnedAt, b: LearnedAt): boolean {
  if (a.at !== 'script' || b.at !== 'script') return false;
  if (a.script !== b.script) return a.script < b.script;
  return a.scene !== null && b.scene !== null && a.scene < b.scene;
}

/** A question's scenes in script order; a whole script comes before its scenes, and scenes that are gone last. */
export function placedScenes(entry: BibleEntry, scripts: readonly KnowledgeScript[]): PlacedScene[] {
  const rank = ({ at }: PlacedScene) => (at.at === 'script' ? [at.script, at.scene ?? -1] : [Infinity, 0]);
  return (entry.questionScenes ?? [])
    .map((scene) => ({ scene, at: learnedAt(scene, scripts) }))
    .sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      return x[0] === y[0] ? x[1] - y[1] : x[0] - y[0];
    });
}

export type QuestionStatus = 'open' | 'working' | 'locked';

export function questionStatus(entry: BibleEntry): QuestionStatus {
  if (!entry.details?.answer?.trim()) return 'open';
  return entry.answerLocked ? 'locked' : 'working';
}

export type QuestionCheck = 'gone' | 'answeredEarly' | 'notLocked';

/** What to look at: a scene that is gone, an answer before the question, and an answer on the page the writers have not settled. */
export function questionChecks(entry: BibleEntry, placed: readonly PlacedScene[]): QuestionCheck[] {
  const of = (part: QuestionPart) => placed.filter((p) => p.scene.part === part);
  const [raised, answered] = [of('raised'), of('answered')];
  return [
    ...(placed.some((p) => p.at.at === 'missing') ? ['gone' as const] : []),
    ...(raised.length > 0 && answered.some((a) => raised.every((r) => isBefore(a.at, r.at))) ? ['answeredEarly' as const] : []),
    ...(answered.length > 0 && questionStatus(entry) !== 'locked' ? ['notLocked' as const] : []),
  ];
}

const statusLabel = (status: QuestionStatus) => (status === 'locked' ? t('story:storyBible.question.locked') : t(`story:storyBible.question.status.${status}`));
const checkLabel = (check: QuestionCheck) => (check === 'gone' ? t('story:storyBible.knows.gone') : t(`story:storyBible.question.checks.${check}`));

/** Every question with its answer, how settled that is, the scenes that show it, and what to check. */
export function questionsReport(groups: readonly KnowledgeGroup[]): ReportTable {
  const rows: string[][] = [];
  const count = { locked: 0, unanswered: 0, toCheck: 0 };
  for (const { entries, scripts, label } of groups) {
    for (const entry of entries) {
      if (entry.kind !== 'question') continue;
      const placed = placedScenes(entry, scripts);
      const places = (part: QuestionPart) => placed
        .filter((p) => p.scene.part === part)
        .map((p) => [label, learnedLabel(p.scene, scripts)].filter(Boolean).join(' · '))
        .join('; ');
      const status = questionStatus(entry);
      const checks = questionChecks(entry, placed);
      if (status === 'locked') count.locked++;
      if (!placed.some((p) => p.scene.part === 'answered')) count.unanswered++;
      if (checks.length) count.toCheck++;
      rows.push([
        entry.name || t('story:storyBible.untitled'),
        entry.details?.answer?.trim() ?? '',
        statusLabel(status),
        places('raised'), places('clue'), places('answered'),
        checks.map(checkLabel).join('; '),
      ]);
    }
  }
  return {
    title: t('story:storyBible.question.report.label'),
    summary: t('story:storyBible.question.report.summary', { questions: rows.length, ...count }),
    columns: [
      t('story:storyBible.question.report.question'), t('story:storyBible.question.report.answer'), t('story:storyBible.question.report.status'),
      t('story:storyBible.question.parts.raised'), t('story:storyBible.question.parts.clue'), t('story:storyBible.question.parts.answered'),
      t('story:storyBible.report.check'),
    ],
    rows,
  };
}
