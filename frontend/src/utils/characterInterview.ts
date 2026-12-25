/**
 * Interview questions for a character: sets of prompts the writer adds to a
 * profile's Interview and answers in the character's voice. The questions are
 * translation keys under `story:characters.interview`; once added they are
 * the writer's own text, to reword, reorder or delete.
 */
const numbered = (set: string) => [1, 2, 3, 4, 5].map((n) => `${set}${n}`);

export interface InterviewSet {
  /** Key under `characters.interview.set`. */
  id: string;
  /** Keys under `characters.interview.question`. */
  questions: string[];
}

export const INTERVIEW_SETS: InterviewSet[] = ['basics', 'wants', 'others']
  .map((id) => ({ id, questions: numbered(id) }));

/**
 * The text of a rich text field, single-spaced. A browser writes `&`, `<`, `>`
 * and the no-break space as entities. A profile from a damaged file or a
 * co-writer may hold something other than text, which counts as empty.
 */
function plainText(html: unknown): string {
  if (typeof html !== 'string') return '';
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

/** The questions the interview does not ask yet. */
export function missingQuestions(html: unknown, questions: readonly string[]): string[] {
  const text = plainText(html);
  return questions.filter((q) => !text.includes(q.replace(/\s+/g, ' ').trim()));
}

function questionHtml(question: string): string {
  const text = question.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div><b>${text}</b></div><div><br></div>`;
}

/** The interview with the questions it lacks added at the end, each with an empty line for the answer. */
export function addQuestions(html: unknown, questions: readonly string[]): string {
  const added = missingQuestions(html, questions).map(questionHtml).join('');
  return (plainText(html) ? html as string : '') + added;
}
