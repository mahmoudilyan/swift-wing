import type { ImportRejection, ImportRow, ImportTarget } from '@swift-wing/database';
import { isBlank, readDomain } from '@swift-wing/shared';
import type { ImportColumn, LeadField } from '@swift-wing/shared';
import { hideValues } from './choose-agreement.ts';
import type { RowAgreement } from './choose-agreement.ts';
import type { CsvFile, CsvRow } from './read-csv.ts';
import { createAgreementReader, findField } from './read-row-agreement.ts';

const longestSummary = 200;
const mayHaveLeft = 'If they said no or withdrew, their date stays.';
const disarmedStart = /^'(?=[=@+-])/;

type Reader = { target: ImportTarget; read: (values: readonly string[]) => string };

function readText(value: string | undefined) {
  return value === undefined || isBlank(value) ? '' : value.trim();
}

function readField(field: LeadField, value: string | undefined) {
  const text = readText(value);
  if (field === 'ads_agreement') {
    return text.replace(disarmedStart, '');
  }
  return field === 'company_domain' ? (readDomain(text) ?? '') : text;
}

function readFullName(columns: readonly ImportColumn[]): Reader['read'] {
  const indexes = (['first', 'last'] as const).flatMap((part) =>
    columns.flatMap(({ index, target }) =>
      target.kind === 'name_part' && target.part === part ? [index] : [],
    ),
  );
  return (values) =>
    indexes
      .map((index) => readText(values[index]))
      .filter((text) => text !== '')
      .join(' ');
}

function createReaders(columns: readonly ImportColumn[]): Reader[] {
  const firstPart = columns.find(({ target }) => target.kind === 'name_part');
  return columns.flatMap((column): Reader[] => {
    const { index, target } = column;
    if (target.kind === 'name_part') {
      return column === firstPart
        ? [{ target: { kind: 'field', field: 'name' }, read: readFullName(columns) }]
        : [];
    }
    return [
      {
        target,
        read:
          target.kind === 'field'
            ? (values) => readField(target.field, values[index])
            : (values) => values[index] ?? '',
      },
    ];
  });
}

function addAnswers(readers: readonly Reader[]): Reader[] {
  const targets = readers.map(({ target }) => target);
  const dateAt = findField(targets, 'agreed_to_ads_on');
  return dateAt === -1 || findField(targets, 'ads_agreement') !== -1
    ? [...readers]
    : readers.toSpliced(dateAt + 1, 0, {
        target: { kind: 'field', field: 'ads_agreement' },
        read: () => '',
      });
}

function findReason(
  unread: string | null,
  { problems, takesDates }: { problems: readonly [boolean, string][]; takesDates: boolean },
) {
  if (unread !== null) {
    return takesDates ? `${unread} ${mayHaveLeft}` : unread;
  }
  return problems.find(([isProblem]) => isProblem)?.[1] ?? null;
}

export function prepareRows(
  file: CsvFile,
  columns: readonly ImportColumn[],
  { leftOut, ...agreement }: RowAgreement & { leftOut: readonly number[] },
) {
  const readers = addAnswers(createReaders(columns));
  const targets = readers.map(({ target }) => target);
  const readAgreement = createAgreementReader(targets, agreement);
  const nameAt = findField(targets, 'name');
  const companyAt = findField(targets, 'company');
  const website = columns.find(
    ({ target }) => target.kind === 'field' && target.field === 'company_domain',
  );

  function prepare({ lineNumber, reason, ...row }: CsvRow) {
    const places = { columnCount: file.columns.length, leftOut };
    const { original, values } = hideValues(row.values, places);
    const { cells, dateProblem, withdrawal } = readAgreement(
      readers.map(({ read }) => read(values)),
      values,
    );
    const name = cells[nameAt] ?? '';
    const company = cells[companyAt] ?? '';
    const address = website === undefined ? '' : readText(values[website.index]);
    const problems: [boolean, string][] = [
      [name === '', 'No name'],
      [company === '' && address === '', 'No company and no website'],
      [address !== '' && readDomain(address) === undefined, 'Not a website address'],
    ];
    const summary = [name, company === '' ? address : company]
      .filter((text) => text !== '')
      .join(', ')
      .slice(0, longestSummary);
    return {
      row: { lineNumber, original, summary, cells, dateProblem, withdrawal },
      isReadable: reason === null,
      reason: findReason(reason, { problems, takesDates: agreement.takesDates }),
    };
  }

  const accepted: ImportRow[] = [];
  const rejections: ImportRejection[] = [];
  for (const line of file.rows) {
    const { isReadable, row, reason } = prepare(line);
    if (reason === null) {
      accepted.push(row);
    } else {
      const { lineNumber, original, summary, withdrawal } = row;
      const left = isReadable && withdrawal !== undefined ? { row } : {};
      rejections.push({ lineNumber, original, summary, reason, ...left });
    }
  }
  return { targets, rows: accepted, rejections };
}
