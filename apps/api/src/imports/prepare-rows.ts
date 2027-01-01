import type { ImportRejection, ImportRow, ImportTarget } from '@swift-wing/database';
import { isBlank, readDomain } from '@swift-wing/shared';
import type { ImportColumn, LeadField } from '@swift-wing/shared';
import type { CsvFile, CsvRow } from './read-csv.ts';

const longestSummary = 200;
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

export function prepareRows({ rows }: CsvFile, columns: readonly ImportColumn[]) {
  const readers = createReaders(columns);
  const targets = readers.map(({ target }) => target);
  const nameAt = targets.findIndex((target) => target.kind === 'field' && target.field === 'name');
  const companyAt = targets.findIndex(
    (target) => target.kind === 'field' && target.field === 'company',
  );
  const website = columns.find(
    ({ target }) => target.kind === 'field' && target.field === 'company_domain',
  );

  function prepare({ lineNumber, values, reason }: CsvRow) {
    const cells = readers.map(({ read }) => read(values));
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
      row: { lineNumber, original: values, summary, cells },
      reason: reason ?? problems.find(([isProblem]) => isProblem)?.[1] ?? null,
    };
  }

  const accepted: ImportRow[] = [];
  const rejections: ImportRejection[] = [];
  for (const line of rows) {
    const { row, reason } = prepare(line);
    if (reason === null) {
      accepted.push(row);
    } else {
      const { lineNumber, original, summary } = row;
      rejections.push({ lineNumber, original, summary, reason });
    }
  }
  return { targets, rows: accepted, rejections };
}
