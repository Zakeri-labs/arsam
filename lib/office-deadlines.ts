import type { Work } from './office';

// Steps have no persistent ID. Count matching titles and dates, including completed
// steps, so reordering unrelated steps or completing a sibling preserves the key.
export function caseDeadlines(work: Pick<Work, 'steps' | 'workflow'> | null) {
  const occurrences = new Map<string, number>();
  const deadlines = [];
  for (const {title, due, done} of work?.steps ?? []) {
    if (!due) continue;
    const identity = JSON.stringify([title, due]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    if (!done) deadlines.push({title, due, key: JSON.stringify(['step', title, due, occurrence])});
  }
  const due = work?.workflow?.deadline;
  if (due) deadlines.push({title: 'مهلت نهایی پرونده', due, key: JSON.stringify(['final', due])});
  return deadlines;
}
