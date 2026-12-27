import { maximumNameLength } from './sheet-contract.ts';
import type { ColumnChoice } from './sheet-contract.ts';

function normalize(name: string) {
  return name.trim().toLowerCase();
}

function findProblem(name: string, names: readonly string[]) {
  const normalized = normalize(name);
  if (normalized === '') {
    return 'Enter a name or exclude this column.';
  }
  if (name.trim().length > maximumNameLength) {
    return `Use at most ${maximumNameLength} characters.`;
  }
  return names.indexOf(normalized) === names.lastIndexOf(normalized)
    ? undefined
    : 'Another column has this name.';
}

export function findColumnProblems(columns: readonly ColumnChoice[]) {
  const names = columns.map(({ name }) => normalize(name));
  const problems = new Map<number, string>();
  for (const { index, name } of columns) {
    const problem = findProblem(name, names);
    if (problem !== undefined) {
      problems.set(index, problem);
    }
  }
  return problems;
}
