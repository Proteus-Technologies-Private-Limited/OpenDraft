/**
 * Choices and Branches report, for Tools → Analytics → Reports: every choice,
 * jump and ending of an interactive script in script order, with its
 * conditions, where it leads and what to look at (utils/branches).
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { formatList } from '../i18n/format';
import { branchFindings, readFlow, type BranchFinding, type Condition, type Flow, type FlowExit, type FlowScene } from './branches';
import type { ReportInput } from './scriptReports';

export const sceneLabel = (scene: Pick<FlowScene, 'heading' | 'number'>): string => (
  scene.heading ? `${scene.number}. ${scene.heading}` : t('story:branches.beforeFirst'));

export const conditionsText = (list: readonly Condition[]): string => (
  formatList(list.map(({ name, is }) => (is ? name : t('story:branches.not', { name })))));

/** Where an exit goes, in words. */
export function exitLabel(flow: Flow, exit: FlowExit): string {
  if (exit.to !== null) return sceneLabel(flow.scenes[exit.to]);
  if (exit.below) return t('story:branches.below');
  return exit.problem === 'gone' ? t('story:branches.sceneGone') : t('story:branches.notLinked');
}

export function findingText(finding: BranchFinding): string {
  return t(`story:branches.checks.${finding.check}`, { condition: finding.condition });
}

export function branchesReport(input: ReportInput): ReportTable {
  const flow = readFlow(input.doc);
  const findings = branchFindings(flow);
  const checksAt = (block: number) => findings.filter((f) => f.block === block).map(findingText).join(' ');
  const rows: string[][] = [];
  const count = { choices: 0, endings: 0 };
  for (const scene of flow.scenes) {
    const label = sceneLabel(scene);
    // What is wrong with the scene itself has a row of its own, above its choices.
    const own = [...new Set([checksAt(scene.block), scene.unreachedLine === null ? '' : checksAt(scene.unreachedLine)])]
      .filter(Boolean).join(' ');
    let told = false;
    const add = (kind: string, text: string, needs: string, to: string, sets: string, check: string) => {
      rows.push([label, kind, text, needs, to, sets, [told ? '' : own, check].filter(Boolean).join(' ')]);
      told = true;
    };
    const exit = (e: FlowExit) => add(
      e.kind === 'choice' ? t('editor:elements.choice') : t('editor:elements.goTo'), e.text,
      conditionsText(e.needs), exitLabel(flow, e), conditionsText(e.sets), e.block === scene.block || e.block === scene.unreachedLine ? '' : checksAt(e.block));
    for (const step of scene.steps) {
      if (step.kind === 'choices') { count.choices += step.exits.length; step.exits.forEach(exit); }
      else if (step.kind === 'goTo') exit(step.exit);
      else if (step.kind === 'ending') { count.endings++; add(t('editor:elements.ending'), step.text, '', '', '', ''); }
    }
    if (!told && own) add('', '', '', '', '', '');
  }
  return {
    title: t('story:branches.report.label'),
    summary: t('story:branches.report.summary', { scenes: flow.scenes.filter((s) => s.heading).length, ...count, toCheck: findings.length }),
    columns: [
      t('story:branches.report.scene'), t('story:branches.report.kind'), t('story:branches.report.text'),
      t('story:branches.report.onlyIf'), t('story:branches.report.goesTo'), t('story:branches.report.makes'),
      t('story:storyBible.report.check'),
    ],
    rows,
    repeatColumns: 1,
  };
}
