import { findAgreementColumns, findAgreementProblems, readDateReadings } from '@swift-wing/shared';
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
import { readChosenColumns } from './choose-columns.ts';
import type { ImportChoices } from './choose-columns.ts';

export type ImportSource = { check: ImportCheck; existingColumns: readonly ExistingColumn[] };
type Purpose = AgreementPart['purpose'];
type OrderOption = { value: AgreementDateOrder; name: string };
export type AgreementView = {
  asksPurpose: boolean;
  waiting: readonly number[];
  leftOut: readonly number[];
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

function describeDate(columns: readonly DescribedColumn[], { answerAt, dateAt }: AgreementColumns) {
  const date = columns.find(({ index }) => index === dateAt);
  const answers = columns.find(({ index }) => index === answerAt);
  return {
    asksHow: date !== undefined,
    hasAnswers: date !== undefined && answers?.holdsAnswers === true,
    unclearDate: date?.unclearDate ?? null,
  };
}

const withoutDate = { asksHow: false, hasAnswers: false, unclearDate: null };

export function describeAgreement(source: ImportSource, choices: ImportChoices): AgreementView {
  const { columns, found } = findColumns(source, choices);
  const asksPurpose = found.asked.length > 0;
  const state = readPurpose(found, choices.purpose);
  const isStored = state === 'settled' || state === 'ads';
  const date = isStored ? describeDate(columns, found) : withoutDate;
  const answers = {
    purpose: asksPurpose ? choices.purpose : null,
    order: date.unclearDate === null ? null : choices.order,
    how: choices.how,
  };
  return {
    ...date,
    asksPurpose,
    waiting: state === 'waiting' ? found.asked : [],
    leftOut: state === 'emails' ? found.about : [],
    problems: findAgreementProblems(columns, found, answers),
    part: choosePart(found, answers),
  };
}

export function choosePurpose(
  source: ImportSource,
  choices: ImportChoices,
  purpose: Purpose,
): ImportChoices {
  const { columns, found } = findColumns(source, choices);
  if (purpose === 'emails' || found.dateAt !== null) {
    return { ...choices, purpose };
  }
  const asked = columns.filter(({ index }) => found.asked.includes(index));
  const date = asked.find(({ holdsDates }) => holdsDates) ?? asked[0];
  const keys = source.check.columns.map(({ index }, position) =>
    index === date?.index ? dateKey : (choices.keys[position] ?? 'leave-out'),
  );
  return { ...choices, keys, purpose };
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
  };
}

export function describeEmailsOnly(headers: readonly string[]) {
  return `We leave out ${list.format(headers)}, and store no agreement to ads.`;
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
