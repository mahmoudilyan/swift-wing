import { readDateReadings } from './agreement-date.ts';
import { mentionsAds } from './agreement-words.ts';
import { leadFields, readLeadField } from './lead-fields.ts';
import type { ColumnField, LeadField } from './lead-fields.ts';
import { foldText, isBlank, readDomain, readEmail, readLinkedinSlug } from './lead-values.ts';
import { leftOutColumn } from './list-contract.ts';
import type { ColumnTarget } from './list-contract.ts';
import { maximumNameLength } from './sheet-contract.ts';

export type ExistingColumn = { id: string; name: string; field: ColumnField | null };

type ImportedFile = {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
  existingColumns?: readonly ExistingColumn[];
};

const sampleSize = 50;
const smallestSample = 3;
const neededShare = 0.8;

const fieldNames: Record<LeadField, readonly string[]> = {
  name: ['name', 'full name', 'contact', 'contact name', 'lead', 'person'],
  company: [
    'company',
    'company name',
    'organization',
    'organisation',
    'employer',
    'account',
    'account name',
  ],
  job_title: ['title', 'job title', 'role', 'position', 'job'],
  company_domain: ['domain', 'website', 'company domain', 'company website', 'url', 'web', 'site'],
  country: ['country', 'location country'],
  industry: ['industry', 'sector'],
  company_size: ['company size', 'employees', 'headcount', 'employee count', 'size'],
  linkedin_url: ['linkedin', 'linkedin url', 'linkedin profile', 'person linkedin url'],
  work_email: ['email', 'work email', 'e mail', 'email address', 'business email'],
  phone: ['phone', 'phone number', 'mobile', 'telephone', 'tel', 'direct phone'],
  agreed_to_ads_on: [
    'agreed to ads on',
    'agreed to ads',
    'agreement to ads date',
    'ads agreement date',
    'ads consent date',
    'ads opt in date',
  ],
  ads_agreement: ['how they agreed to ads', 'how agreed to ads'],
};

const nameParts = {
  first: ['first name', 'given name', 'firstname'],
  last: ['last name', 'surname', 'family name', 'lastname'],
} as const;

const targetsByHeader = new Map<string, ColumnTarget | null>([
  ...leadFields.flatMap((field) =>
    fieldNames[field].map((name) => [name, { kind: 'field', field }] as const),
  ),
  ...(['first', 'last'] as const).flatMap((part) =>
    nameParts[part].map((name) => [name, { kind: 'name_part', part }] as const),
  ),
  [foldText(leftOutColumn), null],
]);

type ValueReader = {
  field: LeadField;
  fits?: (header: string) => boolean;
  matches: (value: string) => boolean;
};

function isDate(value: string) {
  const { dayFirst, monthFirst } = readDateReadings(value);
  return dayFirst !== undefined || monthFirst !== undefined;
}

const valueReaders: ValueReader[] = [
  { field: 'linkedin_url', matches: (value) => readLinkedinSlug(value) !== undefined },
  { field: 'work_email', matches: (value) => readEmail(value) !== undefined },
  {
    field: 'company_domain',
    matches: (value) =>
      !value.includes('@') && !/(^|\.)linkedin\.com$/.test(readDomain(value) ?? 'linkedin.com'),
  },
  { field: 'agreed_to_ads_on', fits: mentionsAds, matches: isDate },
];

function createClaims(columnCount: number) {
  const targets = new Map<number, ColumnTarget | null>();
  const taken = new Set<string>();
  return {
    claimEach(guess: (index: number) => ColumnTarget | null | undefined) {
      for (let index = 0; index < columnCount; index += 1) {
        const target = targets.has(index) ? undefined : guess(index);
        if (target === null) {
          targets.set(index, null);
        } else if (target?.kind === 'new' || (target && !taken.has(JSON.stringify(target)))) {
          targets.set(index, target);
          taken.add(JSON.stringify(target));
        }
      }
    },
    release(isReleased: (target: ColumnTarget) => boolean) {
      for (const [index, target] of targets) {
        if (target !== null && isReleased(target)) {
          targets.delete(index);
        }
      }
    },
    has: (target: ColumnTarget) => taken.has(JSON.stringify(target)),
    targetAt: (index: number) => targets.get(index),
  };
}

function findExistingColumn(header: string, columns: readonly ExistingColumn[]) {
  const text = foldText(header);
  const column = text === '' ? undefined : columns.find(({ name }) => foldText(name) === text);
  if (column === undefined) {
    return undefined;
  }
  const field = readLeadField(column.field);
  if (field === null) {
    return { kind: 'column', columnId: column.id } as const;
  }
  return field === 'agreed_to_ads_on' || field === 'ads_agreement'
    ? ({ kind: 'new', name: column.name } as const)
    : ({ kind: 'field', field } as const);
}

function guessFromValues(header: string, values: readonly string[]) {
  const isFilled = (value: string) => !isBlank(value);
  const firstRows = values.slice(0, sampleSize).filter(isFilled);
  const reader = valueReaders.find(({ fits, matches }) => {
    if (fits?.(header) === false) {
      return false;
    }
    const filled = fits === undefined ? firstRows : values.filter(isFilled).slice(0, sampleSize);
    return (
      filled.length >= smallestSample &&
      filled.filter(matches).length >= filled.length * neededShare
    );
  });
  return reader === undefined ? undefined : ({ kind: 'field', field: reader.field } as const);
}

export function nameNewColumn(header: string, index: number) {
  const name = header.replaceAll('_', ' ').trim().slice(0, maximumNameLength).trim();
  return name === '' ? `Column ${index + 1}` : name.charAt(0).toUpperCase() + name.slice(1);
}

export function guessColumns({ headers, rows, existingColumns = [] }: ImportedFile) {
  const claims = createClaims(headers.length);
  const valuesAt = (index: number) => rows.map((row) => row[index] ?? '');
  claims.claimEach((index) => targetsByHeader.get(foldText(headers[index] ?? '')));
  claims.claimEach((index) => findExistingColumn(headers[index] ?? '', existingColumns));
  claims.claimEach((index) => guessFromValues(headers[index] ?? '', valuesAt(index)));
  claims.claimEach((index) =>
    [headers[index] ?? '', ...valuesAt(index)].every(isBlank) ? null : undefined,
  );
  if (claims.has({ kind: 'field', field: 'name' })) {
    claims.release(({ kind }) => kind === 'name_part');
  }
  return headers.map((header, index): ColumnTarget | null => {
    const target = claims.targetAt(index);
    return target === undefined ? { kind: 'new', name: nameNewColumn(header, index) } : target;
  });
}
