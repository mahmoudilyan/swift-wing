import { setImmediate } from 'node:timers/promises';
import {
  countRefusals,
  createRefusalReader,
  createWithdrawalReader,
  findAgreementColumns,
  findAgreementProblems,
  readAgreementFacts,
  readDateReadings,
  readRefusalKinds,
  saysNo,
  speaksOfConsent,
} from '@swift-wing/shared';
import type {
  AgreementColumns,
  AgreementDateOrder,
  AgreementPart,
  ExistingColumn,
  ImportColumn,
  RefusalColumn,
  Withdrawal,
} from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import type { CsvFile } from './read-csv.ts';

export type RowAgreement = {
  how: string | null;
  order: AgreementDateOrder | null;
  refuses: (values: readonly string[], day: string | null) => boolean;
  findWithdrawal: (values: readonly string[], day: string | null) => Withdrawal | undefined;
  takesDates: boolean;
};

function isDate(value: string) {
  return Object.values(readDateReadings(value)).some((day) => day !== undefined);
}

function findHiddenValues(
  values: readonly string[],
  { columnCount, leftOut }: { columnCount: number; leftOut: readonly number[] },
): ReadonlySet<number> {
  const shift = values.length - columnCount;
  if (shift === 0 || leftOut.length === 0) {
    return new Set(leftOut);
  }
  const places = leftOut.flatMap((index) =>
    Array.from({ length: Math.abs(shift) + 1 }, (_, step) => index + Math.sign(shift) * step),
  );
  const dates = values.flatMap((value, index) => (isDate(value) ? [index] : []));
  return new Set([...places, ...dates]);
}

export function hideValues(
  values: readonly string[],
  places: { columnCount: number; leftOut: readonly number[] },
) {
  const hidden = findHiddenValues(values, places);
  return {
    values: hidden.size === 0 ? values : values.map((value, at) => (hidden.has(at) ? '' : value)),
    original: values.filter((_, at) => !hidden.has(at)),
  };
}

export function listCompleteRows({ rows }: CsvFile) {
  return rows.flatMap(({ values, reason }) => (reason === null ? [values] : []));
}

export async function describeColumns<Column extends { index: number }>(
  content: CsvFile,
  columns: readonly Column[],
) {
  const rows = listCompleteRows(content);
  const now = new Date();
  const described = [];
  for (const column of columns) {
    const header = content.columns[column.index] ?? '';
    const values = rows.map((row) => row[column.index] ?? '');
    described.push({
      ...{ ...column, header, ...readAgreementFacts(values) },
      noCount: values.filter(saysNo).length,
      refusalCount: countRefusals(header, values, now),
    });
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

async function findRefusalColumns(
  content: CsvFile,
  { answerAt, dateAt }: Pick<AgreementColumns, 'answerAt' | 'dateAt'>,
) {
  const rows = listCompleteRows(content);
  const found: RefusalColumn[] = [];
  for (const [index, header] of content.columns.entries()) {
    const values = rows.map((row) => row[index] ?? '');
    const kinds = index === dateAt || index === answerAt ? [] : readRefusalKinds(header, values);
    if (kinds.length > 0) {
      const { order } = readAgreementFacts(values);
      found.push({ index, kinds, isNamed: speaksOfConsent(header), order });
    }
    await setImmediate();
  }
  return found;
}

async function chooseRefusalColumns(
  content: CsvFile,
  places: Pick<AgreementColumns, 'answerAt' | 'dateAt'>,
  {
    hasDates,
    ignored,
    purpose,
  }: { hasDates: boolean; ignored: readonly number[]; purpose: AgreementPart['purpose'] | null },
) {
  const isAsked = purpose !== 'emails' && hasDates;
  const known = isAsked ? await findRefusalColumns(content, places) : [];
  if (ignored.some((ignoredAt) => !known.some(({ index }) => index === ignoredAt))) {
    throw new HttpError(400, 'The request is not valid.');
  }
  return known.filter(({ index }) => !ignored.includes(index));
}

function findsNoes(
  { purpose }: { purpose: AgreementPart['purpose'] | null },
  refusalColumns: readonly RefusalColumn[],
  answerAt: number | null,
) {
  return purpose !== 'emails' && (refusalColumns.length > 0 || answerAt !== null);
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
  const answers = agreement ?? { purpose: null, order: null, how: null, ignored: [] };
  const isOnlyEmails = answers.purpose === 'emails';
  const described = await describeColumns(
    content,
    isOnlyEmails ? addUnusedColumns(content, columns) : columns,
  );
  const found = findAgreementColumns(described, existingColumns);
  const isDated = existingColumns.some(({ field }) => field === 'agreed_to_ads_on');
  const hasDates = found.dateAt !== null || isDated;
  const refusalColumns = await chooseRefusalColumns(content, found, { ...answers, hasDates });
  const problems = Object.values(findAgreementProblems(described, found, answers));
  if (problems.length > 0) {
    throw new HttpError(400, problems.join(' '));
  }
  const date = described.find(({ index }) => index === found.dateAt);
  const order = date?.order ?? answers.order;
  const { answerAt, dateAt } = found;
  const now = new Date();
  return {
    how: answers.how,
    order,
    refuses: createRefusalReader(refusalColumns, { answerAt, now }),
    findWithdrawal: isOnlyEmails
      ? () => undefined
      : createWithdrawalReader(refusalColumns, { answerAt, dateAt, now, order }),
    takesDates: isDated && findsNoes(answers, refusalColumns, answerAt),
    leftOut: isOnlyEmails ? found.about : [],
  };
}
