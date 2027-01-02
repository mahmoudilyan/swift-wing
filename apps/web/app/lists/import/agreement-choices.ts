import {
  findAgreementColumns,
  findAgreementProblems,
  findRefusalColumns,
  readDateReadings,
} from '@swift-wing/shared';
import type {
  AgreementColumns,
  AgreementDateOrder,
  AgreementPart,
  AgreementProblems,
  DescribedColumn,
  ExistingColumn,
  ImportCheck,
} from '@swift-wing/shared';
import { formatDay } from '../../format-day.ts';
import { keyOf, readChosenColumns } from './choose-columns.ts';
import type { ImportChoices } from './choose-columns.ts';

export type ImportSource = { check: ImportCheck; existingColumns: readonly ExistingColumn[] };
type Purpose = AgreementPart['purpose'];
type OrderOption = { value: AgreementDateOrder; name: string };
export type AgreementView = {
  asksPurpose: boolean;
  waiting: readonly number[];
  leftOut: readonly number[];
  dates: readonly number[];
  dateAt: number | null;
  refusals: readonly number[];
  unclearDate: string | null;
  asksHow: boolean;
  hasAnswers: boolean;
  problems: AgreementProblems;
  part: AgreementPart | undefined;
};

const dateKey = 'field-agreed_to_ads_on';
const list = new Intl.ListFormat('en-GB', { type: 'conjunction' });

function describeChosen({ check, existingColumns }: ImportSource, choices: ImportChoices) {
  const facts = new Map(check.columns.map((column) => [column.index, column]));
  return readChosenColumns(check.columns, choices, existingColumns).flatMap(
    ({ index, target }): DescribedColumn[] => {
      const column = facts.get(index);
      return column === undefined ? [] : [{ ...column, target }];
    },
  );
}

function findColumns(source: ImportSource, choices: ImportChoices) {
  const columns = describeChosen(source, choices);
  return { columns, found: findAgreementColumns(columns, source.existingColumns) };
}

function choosePart(
  { asked, dateAt }: AgreementColumns,
  { how, order, purpose }: Pick<ImportChoices, 'how' | 'order' | 'purpose'>,
): AgreementPart | undefined {
  if (purpose === 'emails') {
    return { purpose, order: null, how: null };
  }
  const isSettled = asked.length === 0 ? dateAt !== null : purpose === 'ads';
  return isSettled ? { purpose: 'ads', order, how: how.trim() || null } : undefined;
}

function readPurpose({ asked }: AgreementColumns, purpose: Purpose | null) {
  if (asked.length === 0) {
    return 'settled';
  }
  return purpose ?? 'waiting';
}

const noDate = {
  ...{ asksHow: false, hasAnswers: false },
  ...{ dateAt: null, refusals: [], unclearDate: null },
};

function findRefusals(
  { check: { columns } }: ImportSource,
  { answerAt, dateAt }: AgreementColumns,
) {
  const holding = new Set(
    columns.flatMap((column) => (column.holdsRefusals ? [column.index] : [])),
  );
  const headers = columns.map(({ header }) => header);
  return findRefusalColumns(headers, { answerAt, dateAt })
    .map(({ index }) => index)
    .filter((index) => holding.has(index));
}

function describeDate(
  source: ImportSource,
  columns: readonly DescribedColumn[],
  found: AgreementColumns,
) {
  const date = columns.find(({ index }) => index === found.dateAt);
  if (date === undefined) {
    return noDate;
  }
  const answers = columns.find(({ index }) => index === found.answerAt);
  return {
    asksHow: true,
    dateAt: date.index,
    hasAnswers: answers?.holdsAnswers === true,
    refusals: findRefusals(source, found),
    unclearDate: date.unclearDate,
  };
}

function listDates({ asked, dateAt, dates }: AgreementColumns, state: string) {
  const isAnswered = dateAt !== null && !asked.includes(dateAt);
  return state !== 'ads' || isAnswered || dates.length < 2 ? [] : dates;
}

export function describeAgreement(source: ImportSource, choices: ImportChoices): AgreementView {
  const { columns, found } = findColumns(source, choices);
  const asksPurpose = found.asked.length > 0;
  const state = readPurpose(found, choices.purpose);
  const isStored = state === 'settled' || state === 'ads';
  const date = isStored ? describeDate(source, columns, found) : noDate;
  const dates = listDates(found, state);
  const isDateOpen = dates.length > 0 && found.dateAt === null && !choices.withoutDate;
  const answers = {
    purpose: asksPurpose ? choices.purpose : null,
    order: date.unclearDate === null ? null : choices.order,
    how: choices.how,
  };
  return {
    ...date,
    asksPurpose,
    dates,
    waiting: state === 'waiting' ? found.asked : [],
    leftOut: state === 'emails' ? found.about : [],
    problems: {
      ...findAgreementProblems(columns, found, answers),
      ...(isDateOpen ? { date: 'Choose a column.' } : {}),
    },
    part: choosePart(found, answers),
  };
}

export function chooseDate(
  { check }: ImportSource,
  choices: ImportChoices,
  date: number | null,
): ImportChoices {
  const keys = check.columns.map(({ index, target }, position) => {
    const key = choices.keys[position] ?? 'leave-out';
    if (index === date) {
      return dateKey;
    }
    const suggested = keyOf(target);
    return key === dateKey ? (suggested === dateKey ? 'new' : suggested) : key;
  });
  const isSame = keys.join() === choices.keys.join();
  return { ...choices, keys, order: isSame ? choices.order : null, withoutDate: date === null };
}

export function choosePurpose(
  source: ImportSource,
  choices: ImportChoices,
  purpose: Purpose,
): ImportChoices {
  const { found } = findColumns(source, choices);
  const chosen = { ...choices, purpose, withoutDate: false };
  return purpose === 'emails' || found.dateAt !== null || found.likelyDate === null
    ? chosen
    : chooseDate(source, chosen, found.likelyDate);
}

export function chooseOrder(choices: ImportChoices, order: AgreementDateOrder): ImportChoices {
  return { ...choices, order };
}

export function chooseHow(choices: ImportChoices, how: string): ImportChoices {
  return { ...choices, how };
}

export function chooseTarget(
  source: ImportSource,
  choices: ImportChoices,
  { key, position }: { key: string; position: number },
): ImportChoices {
  const changed = {
    ...choices,
    keys: choices.keys.map((other, at) => (at === position ? key : other)),
  };
  const before = findColumns(source, choices).found;
  const after = findColumns(source, changed).found;
  const index = source.check.columns[position]?.index;
  const wasLeftOut = describeAgreement(source, choices).leftOut.some((left) => left === index);
  const isSamePurpose = !wasLeftOut && before.asked.join() === after.asked.join();
  return {
    ...changed,
    purpose: isSamePurpose ? choices.purpose : null,
    order: before.dateAt === after.dateAt ? choices.order : null,
    withoutDate: after.dateAt === null && (before.dateAt !== null || choices.withoutDate),
  };
}

export function describeEmailsOnly(headers: readonly string[]) {
  return `We leave out ${list.format(headers)}, and store no agreement to ads.`;
}

export function describePurpose(
  { dateAt, leftOut, problems }: Pick<AgreementView, 'dateAt' | 'leftOut' | 'problems'>,
  { nameAt, purpose }: { nameAt: (index: number) => string; purpose: Purpose | null },
) {
  if (leftOut.length > 0) {
    return describeEmailsOnly(leftOut.map(nameAt));
  }
  if (purpose !== 'ads' || problems.date !== undefined) {
    return '';
  }
  return dateAt === null
    ? 'We use no column as the day when they agreed, so we store no agreement to ads.'
    : `We use ${nameAt(dateAt)} as the day when they agreed.`;
}

export function describeRefusals(headers: readonly string[]) {
  return `We also read ${list.format(headers)}. People who said no or withdrew there get no date.`;
}

export function describeOrder(date: string) {
  const { dayFirst, monthFirst } = readDateReadings(date);
  const readings: [AgreementDateOrder, string | undefined][] = [
    ['day_first', dayFirst],
    ['month_first', monthFirst],
  ];
  return {
    label: `How should we read ${date}?`,
    options: readings.flatMap(([value, day]): OrderOption[] =>
      day === undefined ? [] : [{ value, name: formatDay(day) }],
    ),
  };
}
