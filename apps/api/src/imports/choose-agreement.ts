import { setImmediate } from 'node:timers/promises';
import {
  findAgreementColumns,
  findAgreementProblems,
  readAgreementFacts,
} from '@swift-wing/shared';
import type {
  AgreementDateOrder,
  AgreementPart,
  ExistingColumn,
  ImportColumn,
} from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import type { CsvFile } from './read-csv.ts';

export type RowAgreement = { how: string | null; order: AgreementDateOrder | null };

export function cutValues(values: readonly string[], leftOut: readonly number[]) {
  return leftOut.length === 0 ? [...values] : values.filter((_, index) => !leftOut.includes(index));
}

export function listCompleteRows({ rows }: CsvFile) {
  return rows.flatMap(({ values, reason }) => (reason === null ? [values] : []));
}

export async function describeColumns<Column extends { index: number }>(
  content: CsvFile,
  columns: readonly Column[],
) {
  const rows = listCompleteRows(content);
  const described = [];
  for (const column of columns) {
    const facts = readAgreementFacts(rows.map((values) => values[column.index] ?? ''));
    described.push({ ...column, header: content.columns[column.index] ?? '', ...facts });
    await setImmediate();
  }
  return described;
}

function addUnusedColumns({ columns }: CsvFile, used: readonly ImportColumn[]): ImportColumn[] {
  const indexes = new Set(used.map(({ index }) => index));
  const unused = columns.flatMap((name, index): ImportColumn[] =>
    indexes.has(index) ? [] : [{ index, target: { kind: 'new', name } }],
  );
  return [...used, ...unused];
}

export async function chooseAgreement(
  content: CsvFile,
  {
    agreement,
    columns,
    existingColumns,
  }: {
    agreement: AgreementPart | undefined;
    columns: readonly ImportColumn[];
    existingColumns: readonly ExistingColumn[];
  },
): Promise<RowAgreement & { leftOut: readonly number[] }> {
  const answers = agreement ?? { purpose: null, order: null, how: null };
  const isOnlyEmails = answers.purpose === 'emails';
  const described = await describeColumns(
    content,
    isOnlyEmails ? addUnusedColumns(content, columns) : columns,
  );
  const found = findAgreementColumns(described, existingColumns);
  const problems = Object.values(findAgreementProblems(described, found, answers));
  if (problems.length > 0) {
    throw new HttpError(400, problems.join(' '));
  }
  const date = described.find(({ index }) => index === found.dateAt);
  return {
    how: answers.how,
    order: date?.order ?? answers.order,
    leftOut: isOnlyEmails ? found.about : [],
  };
}
