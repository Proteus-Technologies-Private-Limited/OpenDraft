/** The prompt book's paperwork (utils/promptBook): the cue sheet, whole or for one department, and the blocking. */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import type { ReportInput, ReportPart } from './scriptReports';
import { DEPARTMENTS, calledOn, cueLabel, marksOf, promptScript, type Department, type Found, type PromptBook, type PromptScript } from './promptBook';

export const departmentName = (department: Department): string => t(`tools:promptBook.department.${department}`);

/** The departments with a cue. */
export const cueSheetParts = (input: ReportInput): ReportPart[] =>
  DEPARTMENTS.filter((d) => input.promptBook?.cues.some((c) => c.department === d)).map((d) => ({ id: d, label: departmentName(d) }));

type Input = Pick<ReportInput, 'doc' | 'promptBook' | 'pages' | 'part'>;

const pageOf = (input: Input, script: PromptScript, at: Found): string => input.pages?.[script.lines[at.line].nodeIndex] ?? '';
const quote = (script: PromptScript, at: Found): string => [calledOn(script, at), at.check ? `(${t('tools:promptBook.checkPlace')})` : ''].filter(Boolean).join(' ');

/** Every cue in the order it is called, or one department's. */
export function cueSheetReport(input: Input): ReportTable {
  const script = promptScript(input.doc);
  const book: PromptBook | null = input.promptBook ?? null;
  const marks = marksOf(book, script);
  const cues = marks.filter((m) => m.kind === 'cue' && (!input.part || m.cue!.department === input.part));
  const standbys = new Map(marks.flatMap((m) => (m.kind === 'standby' ? [[m.id, m.at] as const] : [])));
  return {
    title: [t('tools:promptBook.cueSheet'), input.part ? departmentName(input.part as Department) : ''].filter(Boolean).join(' · '),
    summary: cues.length
      ? DEPARTMENTS.flatMap((d) => {
        const count = cues.filter((m) => m.cue!.department === d).length;
        return count ? [`${departmentName(d)}: ${count}`] : [];
      }).join(' · ')
      : t('tools:promptBook.noCues'),
    columns: [
      t('tools:promptBook.cue'), t('tools:promptBook.page'), t('tools:promptBook.scene'),
      t('tools:promptBook.standby'), t('tools:promptBook.calledOn'), t('tools:promptBook.what'),
    ],
    columnShares: [10, 7, 8, 25, 28, 30],
    rows: cues.map(({ cue, at }) => {
      const standby = standbys.get(cue!.id);
      return [
        cueLabel(book, cue!), pageOf(input, script, at), script.scenes[at.line],
        standby ? [pageOf(input, script, standby), quote(script, standby)].filter(Boolean).join(' · ') : '',
        quote(script, at), cue!.text,
      ];
    }),
  };
}

export function blockingReport(input: Input): ReportTable {
  const script = promptScript(input.doc);
  const moves = marksOf(input.promptBook ?? null, script).filter((m) => m.kind === 'move');
  return {
    title: t('tools:promptBook.blocking'),
    summary: moves.length ? undefined : t('tools:promptBook.noMoves'),
    columns: [t('tools:promptBook.page'), t('tools:promptBook.scene'), t('tools:promptBook.onWords'), t('tools:promptBook.move')],
    columnShares: [8, 9, 38, 45],
    rows: moves.map(({ move, at }) => [pageOf(input, script, at), script.scenes[at.line], quote(script, at), move!.text]),
  };
}
