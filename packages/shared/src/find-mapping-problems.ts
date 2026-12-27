import type { ExistingColumn } from './guess-columns.ts';
import { leadFieldLabels } from './lead-fields.ts';
import type { LeadField } from './lead-fields.ts';
import type { ColumnTarget, ImportColumn } from './list-contract.ts';

export type MappingProblem = { index: number | null; message: string };

type Mapping = {
  columns: readonly ImportColumn[];
  existingColumns?: readonly ExistingColumn[];
};

const partLabels = { first: 'First name', last: 'Last name' } as const;

function normalize(name: string) {
  return name.trim().toLowerCase();
}

function describeTarget(target: ColumnTarget, existingColumns: readonly ExistingColumn[]) {
  switch (target.kind) {
    case 'field':
      return leadFieldLabels[target.field];
    case 'name_part':
      return partLabels[target.part];
    case 'column':
      return existingColumns.find(({ id }) => id === target.columnId)?.name ?? '';
    case 'new':
      return target.name;
  }
}

function readKey(target: ColumnTarget) {
  return target.kind === 'new' ? `new ${normalize(target.name)}` : JSON.stringify(target);
}

function findRepeatedTargets({ columns, existingColumns = [] }: Mapping): MappingProblem[] {
  const keys = columns.map(({ target }) => readKey(target));
  const names = columns.map(({ target }) => normalize(describeTarget(target, existingColumns)));
  const existingNames = new Set(existingColumns.map(({ name }) => normalize(name)));
  return columns.flatMap(({ index, target }, position) => {
    const name = normalize(describeTarget(target, existingColumns));
    const isTargetRepeated = keys.filter((key) => key === readKey(target)).length > 1;
    const isNameTaken =
      target.kind === 'new' &&
      (existingNames.has(name) || names.some((other, at) => at !== position && other === name));
    return isTargetRepeated || isNameTaken
      ? [{ index, message: `${describeTarget(target, existingColumns)} is used twice.` }]
      : [];
  });
}

export function findMappingProblems(mapping: Mapping): MappingProblem[] {
  const { columns } = mapping;
  const hasField = (...fields: LeadField[]) =>
    columns.some(({ target }) => target.kind === 'field' && fields.includes(target.field));
  const nameParts = columns.filter(({ target }) => target.kind === 'name_part');
  const problems = findRepeatedTargets(mapping);
  if (hasField('name')) {
    problems.push(
      ...nameParts.map(({ index }) => ({
        index,
        message: 'Use Name, or First name and Last name.',
      })),
    );
  } else if (nameParts.length === 0) {
    problems.push({ index: null, message: 'Choose which column is the name.' });
  }
  if (!hasField('company', 'company_domain')) {
    problems.push({
      index: null,
      message: 'Choose which column is the company or its website.',
    });
  }
  return problems;
}
