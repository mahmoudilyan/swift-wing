import { readAgreementAnswer, saysNo, saysOnlyYesOrNo } from './agreement-answer.ts';
import { readDateReadings } from './agreement-date.ts';
import type { AgreementDateOrder } from './agreement-date.ts';
import {
  endsAgreement,
  mayBeAgreement,
  namesAdsPlace,
  namesConsent,
  namesDate,
  namesOnlyOtherChannel,
  saysAgreedToAds,
} from './agreement-words.ts';
import type { ExistingColumn } from './guess-columns.ts';
import type { ColumnField } from './lead-fields.ts';
import { foldText } from './lead-values.ts';
import type { AgreementPart, ColumnTarget, ImportColumn } from './list-contract.ts';

type AgreementFacts = {
  holdsAnswers: boolean;
  holdsDates: boolean;
  unclearDate: string | null;
};

export type DescribedColumn = ImportColumn & AgreementFacts & { header: string };
export type AgreementAnswers = Pick<AgreementPart, 'how' | 'order'> & {
  purpose: AgreementPart['purpose'] | null;
};
export type AgreementColumns = {
  asked: number[];
  about: number[];
  dates: number[];
  likelyDate: number | null;
  dateAt: number | null;
  answerAt: number | null;
};
export type AgreementProblems = Partial<Record<keyof AgreementAnswers | 'date', string>>;

const shortestDate = 8;

function findDates(values: readonly string[]) {
  return values.flatMap((value) => {
    const text = value.trim();
    const { dayFirst, monthFirst } =
      text.length >= shortestDate && /\p{Nd}/u.test(text) ? readDateReadings(text) : {};
    return dayFirst === undefined && monthFirst === undefined
      ? []
      : [{ text, dayFirst, monthFirst }];
  });
}

export function readAgreementFacts(
  values: readonly string[],
): AgreementFacts & { order: AgreementDateOrder | null } {
  const dates = findDates(values);
  const hasDayFirst = dates.some(({ monthFirst }) => monthFirst === undefined);
  const hasMonthFirst = dates.some(({ dayFirst }) => dayFirst === undefined);
  const isDecided = hasDayFirst !== hasMonthFirst;
  const unclear = isDecided
    ? undefined
    : dates.find(
        ({ dayFirst, monthFirst }) =>
          dayFirst !== undefined && monthFirst !== undefined && dayFirst !== monthFirst,
      );
  const decided = hasDayFirst ? 'day_first' : 'month_first';
  return {
    holdsAnswers: values.some((value) => readAgreementAnswer(value) !== null),
    holdsDates: dates.length > 0,
    unclearDate: unclear?.text ?? null,
    order: isDecided ? decided : null,
  };
}

type Goal = { name: string; field: ColumnField | null };

function readTarget(target: ColumnTarget, existingColumns: readonly ExistingColumn[]): Goal {
  const own = { name: '', field: null };
  switch (target.kind) {
    case 'field':
      return { name: '', field: target.field };
    case 'column':
      return existingColumns.find(({ id }) => id === target.columnId) ?? own;
    case 'new':
      return existingColumns.find(({ name }) => foldText(name) === foldText(target.name)) ?? own;
    case 'name_part':
      return own;
  }
}

function isAboutAgreement(field: ColumnField | null) {
  return field === 'agreed_to_ads_on' || field === 'ads_agreement';
}

function isOtherLeadField({ kind }: ColumnTarget, field: ColumnField | null) {
  return kind === 'name_part' || (field !== null && !isAboutAgreement(field));
}

function readUse(
  { header, holdsDates, target }: DescribedColumn,
  existingColumns: readonly ExistingColumn[],
) {
  const { field, name } = readTarget(target, existingColumns);
  const names = [header, name].filter((text) => namesConsent(text, holdsDates));
  const given = names.filter((text) => !endsAgreement(text));
  const isDatedConsent = given.some((text) => holdsDates || namesDate(text));
  const isOther = isOtherLeadField(target, field);
  return {
    isAsked: (field === 'agreed_to_ads_on' || isDatedConsent) && !saysAgreedToAds(header),
    isAbout: isAboutAgreement(field) || (names.length > 0 && (holdsDates || !isOther)),
    field: target.kind === 'new' ? null : field,
  };
}

function rankDate(header: string) {
  if (namesAdsPlace(header)) {
    return 2;
  }
  return namesOnlyOtherChannel(header) ? 0 : 1;
}

function findLikelyDate(columns: readonly DescribedColumn[]) {
  const best = Math.max(...columns.map(({ header }) => rankDate(header)));
  const likely = columns.filter(({ header }) => rankDate(header) === best);
  return likely.length === 1 ? (likely[0]?.index ?? null) : null;
}

function findDateColumns(
  columns: readonly DescribedColumn[],
  { asked, dateAt }: Pick<AgreementColumns, 'asked' | 'dateAt'>,
) {
  const possible = columns.filter(
    ({ header, index }) => asked.includes(index) && (index === dateAt || mayBeAgreement(header)),
  );
  const hasDates = possible.some(({ holdsDates }) => holdsDates);
  const offered = possible.filter(
    ({ holdsDates, index }) => holdsDates || !hasDates || index === dateAt,
  );
  return { dates: offered.map(({ index }) => index), likelyDate: findLikelyDate(offered) };
}

export function findAgreementColumns(
  columns: readonly DescribedColumn[],
  existingColumns: readonly ExistingColumn[],
): AgreementColumns {
  const uses = columns.map((column) => ({
    index: column.index,
    ...readUse(column, existingColumns),
  }));
  const findField = (wanted: ColumnField) =>
    uses.find(({ field }) => field === wanted)?.index ?? null;
  const asked = uses.flatMap(({ index, isAsked }) => (isAsked ? [index] : []));
  const dateAt = findField('agreed_to_ads_on');
  return {
    asked,
    about: uses.flatMap(({ index, isAbout }) => (isAbout ? [index] : [])),
    ...findDateColumns(columns, { asked, dateAt }),
    dateAt,
    answerAt: findField('ads_agreement'),
  };
}

function findAnswerProblem(how: string | null, holdsAnswers: boolean) {
  const isGiven = how !== null && how.trim() !== '';
  if (isGiven && readAgreementAnswer(how) === null) {
    return saysNo(how) && !saysOnlyYesOrNo(how)
      ? 'This reads like a no, because of a word such as no, not, reject or withdraw. Say it in other words.'
      : 'Yes or no is not enough. Say how they agreed.';
  }
  return isGiven || holdsAnswers ? undefined : 'Say how they agreed.';
}

export function findAgreementProblems(
  columns: readonly DescribedColumn[],
  { answerAt, asked, dateAt }: AgreementColumns,
  { how, order, purpose }: AgreementAnswers,
): AgreementProblems {
  if (purpose === 'emails') {
    return {};
  }
  if (asked.length > 0 && purpose === null) {
    return { purpose: 'Choose what they agreed to.' };
  }
  const date = columns.find(({ index }) => index === dateAt);
  if (date === undefined) {
    return {};
  }
  const answers = columns.find(({ index }) => index === answerAt);
  const isOrderMissing = date.unclearDate !== null && order === null;
  const howProblem = findAnswerProblem(how, answers?.holdsAnswers ?? false);
  return {
    ...(isOrderMissing ? { order: 'Choose how to read this date.' } : {}),
    ...(howProblem === undefined ? {} : { how: howProblem }),
  };
}
