import {
  findMappingProblems,
  leadFieldLabels,
  leadFields,
  maximumNameLength,
  nameNewColumn,
  readLeadField,
} from '@swift-wing/shared';
import type {
  AgreementDateOrder,
  AgreementPart,
  ColumnTarget,
  ExistingColumn,
  ImportCheck,
  ImportColumn,
  LeadField,
} from '@swift-wing/shared';

export type ImportList = { id: string; name: string; columns: readonly ExistingColumn[] };
export type FileColumn = ImportCheck['columns'][number];
export type ImportChoices = {
  name: string;
  keys: readonly string[];
  purpose: AgreementPart['purpose'] | null;
  order: AgreementDateOrder | null;
  how: string;
  ignored: readonly number[];
  withoutDate: boolean;
};
export type ImportProblems = {
  name: string | undefined;
  general: readonly string[];
  columns: ReadonlyMap<number, string>;
};

type Option = { key: string; label: string; target: ColumnTarget | null };

const leaveOut: Option = { key: 'leave-out', label: 'Leave out', target: null };
const nameParts: readonly Option[] = [
  { key: 'first', label: 'First name', target: { kind: 'name_part', part: 'first' } },
  { key: 'last', label: 'Last name', target: { kind: 'name_part', part: 'last' } },
];

function offerField(field: LeadField): Option {
  return {
    key: `field-${field}`,
    label: leadFieldLabels[field],
    target: { kind: 'field', field },
  };
}

export function listTargets(
  { header, index, target }: Pick<FileColumn, 'header' | 'index' | 'target'>,
  existingColumns: readonly ExistingColumn[],
): Option[] {
  const owned = new Set(existingColumns.map(({ field }) => field));
  const ownedFirst = leadFields.toSorted(
    (left, right) => Number(owned.has(right)) - Number(owned.has(left)),
  );
  const newName = target?.kind === 'new' ? target.name : nameNewColumn(header, index);
  return [
    ...ownedFirst.map(offerField),
    ...nameParts,
    ...existingColumns
      .filter(({ field }) => readLeadField(field) === null)
      .map(({ id, name }): Option => ({
        key: `column-${id}`,
        label: name,
        target: { kind: 'column', columnId: id },
      })),
    {
      key: 'new',
      label: `New column, ${newName}`,
      target: { kind: 'new', name: newName },
    },
    leaveOut,
  ];
}

export function keyOf(target: ColumnTarget | null) {
  switch (target?.kind) {
    case undefined:
      return leaveOut.key;
    case 'field':
      return `field-${target.field}`;
    case 'name_part':
      return target.part;
    case 'column':
      return `column-${target.columnId}`;
    case 'new':
      return 'new';
  }
}

function suggestName(fileName: string) {
  const name = fileName
    .replace(/\.[^.]*$/, '')
    .replaceAll(/[-_]+/g, ' ')
    .trim()
    .slice(0, maximumNameLength);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function startChoices(fileName: string, { columns }: ImportCheck): ImportChoices {
  return {
    name: suggestName(fileName),
    keys: columns.map(({ target }) => keyOf(target)),
    purpose: null,
    order: null,
    how: '',
    ignored: [],
    withoutDate: false,
  };
}

export function readChosenColumns(
  columns: readonly FileColumn[],
  { keys }: Pick<ImportChoices, 'keys'>,
  existingColumns: readonly ExistingColumn[],
): ImportColumn[] {
  return columns.flatMap((column, position) => {
    const options = listTargets(column, existingColumns);
    const target = options.find(({ key }) => key === keys[position])?.target ?? null;
    return target === null ? [] : [{ index: column.index, target }];
  });
}

export function findImportProblems(
  columns: readonly ImportColumn[],
  { existingColumns, name }: { existingColumns: readonly ExistingColumn[]; name: string | null },
): ImportProblems {
  const problems = findMappingProblems({ columns, existingColumns });
  return {
    name: name?.trim() === '' ? 'Enter a list name.' : undefined,
    general: problems.flatMap(({ index, message }) => (index === null ? [message] : [])),
    columns: new Map(
      problems.flatMap(({ index, message }) => (index === null ? [] : [[index, message] as const])),
    ),
  };
}

export function hasImportProblem({ name, general, columns }: ImportProblems) {
  return name !== undefined || general.length > 0 || columns.size > 0;
}
