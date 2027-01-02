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
import { formatCount } from '../../format-count.ts';
import { formatDay } from '../../format-day.ts';
import { keyOf, readChosenColumns } from './choose-columns.ts';
import type { ImportChoices } from './choose-columns.ts';

export type ImportSource = { check: ImportCheck; existingColumns: readonly ExistingColumn[] };
type Purpose = AgreementPart['purpose'];
type ReadRows = { index: number; rowCount: number };
type ListDates = 'too' | 'only' | null;
type OrderOption = { value: AgreementDateOrder; name: string };
export type AgreementView = {
  asksPurpose: boolean;
  waiting: readonly number[];
  leftOut: readonly number[];
  dates: readonly number[];
  dateAt: number | null;
  listDates: ListDates;
  refusals: readonly (ReadRows & { isIgnored: boolean })[];
  noes: ReadRows | null;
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
  { asked }: AgreementColumns,
  {
    hasPart,
    how,
    ignored,
    order,
    purpose,
  }: Pick<ImportChoices, 'how' | 'ignored' | 'order' | 'purpose'> & { hasPart: boolean },
): AgreementPart | undefined {
  if (purpose === 'emails') {
    return { purpose, order: null, how: null, ignored: [] };
  }
  const isSettled = asked.length === 0 ? hasPart : purpose === 'ads';
  return isSettled
    ? { purpose: 'ads', order, how: how.trim() || null, ignored: [...ignored] }
    : undefined;
}

function readPurpose({ asked }: AgreementColumns, purpose: Purpose | null) {
  if (asked.length === 0) {
    return 'settled';
  }
  return purpose ?? 'waiting';
}

const noDate = {
  ...{ asksHow: false, hasAnswers: false },
  ...{ dateAt: null, listDates: null, noes: null, refusals: [], unclearDate: null },
};

function findNoes({ check }: ImportSource, { answerAt }: AgreementColumns) {
  const rowCount = check.columns.find(({ index }) => index === answerAt)?.noCount ?? 0;
  return answerAt === null || rowCount === 0 ? null : { index: answerAt, rowCount };
}

function findRefusals(
  { check: { columns } }: ImportSource,
  { answerAt, dateAt }: AgreementColumns,
  ignored: readonly number[],
) {
  return columns.flatMap(({ index, refusalCount }) =>
    refusalCount === null || index === dateAt || index === answerAt
      ? []
      : [{ index, rowCount: refusalCount, isIgnored: ignored.includes(index) }],
  );
}

function findListDates(
  source: ImportSource,
  {
    found,
    ignored,
  }: Pick<ReturnType<typeof findColumns>, 'found'> & Pick<ImportChoices, 'ignored'>,
) {
  const noes = findNoes(source, found);
  const refusals = findRefusals(source, found, ignored);
  const listDates: ListDates = noes === null && refusals.length === 0 ? null : 'only';
  return { ...noDate, listDates, noes, refusals };
}

function describeDate(
  source: ImportSource,
  { columns, found, ignored }: ReturnType<typeof findColumns> & Pick<ImportChoices, 'ignored'>,
) {
  const date = columns.find(({ index }) => index === found.dateAt);
  const hasListDates = source.existingColumns.some(({ field }) => field === 'agreed_to_ads_on');
  if (date === undefined) {
    return hasListDates ? findListDates(source, { found, ignored }) : noDate;
  }
  const answers = columns.find(({ index }) => index === found.answerAt);
  return {
    asksHow: true,
    dateAt: date.index,
    hasAnswers: answers?.holdsAnswers === true,
    listDates: hasListDates ? ('too' as const) : null,
    noes: findNoes(source, found),
    refusals: findRefusals(source, found, ignored),
    unclearDate: date.unclearDate,
  };
}

function listDates({ asked, dateAt, dates }: AgreementColumns, state: string) {
  const isAnswered = dateAt !== null && !asked.includes(dateAt);
  return state !== 'ads' || isAnswered || dates.length < 2 ? [] : dates;
}

function readState(found: AgreementColumns, { purpose, withoutDate }: ImportChoices) {
  const state = readPurpose(found, purpose);
  const dates = listDates(found, state);
  const isDateOpen = dates.length > 0 && found.dateAt === null && !withoutDate;
  const isRead = (state === 'settled' || state === 'ads') && !isDateOpen;
  return { dates, isDateOpen, isRead, state };
}

export function describeAgreement(source: ImportSource, choices: ImportChoices): AgreementView {
  const { columns, found } = findColumns(source, choices);
  const asksPurpose = found.asked.length > 0;
  const { dates, isDateOpen, isRead, state } = readState(found, choices);
  const date = isRead ? describeDate(source, { columns, found, ignored: choices.ignored }) : noDate;
  const answers = {
    purpose: asksPurpose ? choices.purpose : null,
    order: date.unclearDate === null ? null : choices.order,
    how: choices.how,
    ignored: date.refusals.flatMap(({ index, isIgnored }) => (isIgnored ? [index] : [])),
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
    part: choosePart(found, {
      ...answers,
      hasPart: found.dateAt !== null || date.listDates !== null,
    }),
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
  return {
    ...{ ...choices, keys, withoutDate: date === null },
    order: isSame ? choices.order : null,
    ignored: isSame ? choices.ignored : [],
  };
}

export function choosePurpose(
  source: ImportSource,
  choices: ImportChoices,
  purpose: Purpose,
): ImportChoices {
  const { found } = findColumns(source, choices);
  const chosen = { ...choices, purpose, ignored: [], withoutDate: false };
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

export function chooseIgnored(
  choices: ImportChoices,
  { index, isIgnored }: { index: number; isIgnored: boolean },
): ImportChoices {
  const others = choices.ignored.filter((other) => other !== index);
  return { ...choices, ignored: isIgnored ? [...others, index] : others };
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
  const isSameDate = before.dateAt === after.dateAt;
  const isSameFile = isSamePurpose && isSameDate && before.answerAt === after.answerAt;
  return {
    ...changed,
    purpose: isSamePurpose ? choices.purpose : null,
    order: isSameDate ? choices.order : null,
    ignored: isSameFile ? choices.ignored : [],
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

export function describeRefusals({ name, rowCount }: { name: string; rowCount: number }) {
  return `${name}: ${rowCount === 0 ? '' : 'up to '}${formatCount(rowCount, 'row')}`;
}

export function describeNoes({ name, rowCount }: { name: string; rowCount: number }) {
  const answers = `${formatCount(rowCount, 'answer')} in ${name}`;
  return rowCount === 1
    ? `${answers} reads like a no. This row gets no date.`
    : `${answers} read like a no. These rows get no date.`;
}

export function describeListDates(listDates: 'too' | 'only') {
  const people = 'People who are already in this list lose their date';
  const start =
    listDates === 'too' ? `${people} too,` : `We take no date from this file. ${people}`;
  return `${start} when their row clearly says no or that they withdrew. A row that is older than their date changes nothing.`;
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
