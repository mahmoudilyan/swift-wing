import { readAgreementAnswer } from './agreement-answer.ts';
import { readDateReadings } from './agreement-date.ts';
import type { AgreementDateOrder } from './agreement-date.ts';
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
export type AgreementAnswers = Omit<AgreementPart, 'purpose'> & {
  purpose: AgreementPart['purpose'] | null;
};
export type AgreementColumns = {
  asked: number[];
  about: number[];
  dateAt: number | null;
  answerAt: number | null;
};
export type AgreementProblems = { [Question in keyof AgreementPart]?: string };

const consentWords = /(?:^| )(?:consent|opt(?:ed)? ?in|agreed|permission)|وافق/u;
const agreeWord = /(?:^| )agree/;
const dateWords = /date|time|(?:^| )(?:on|at|when|day|since)(?: |$)|تاريخ|يوم|وقت/u;
const adsWords = /(?:^| )(?:ads|advert[a-z]*)(?: |$)|اعلان/u;
const refusingWords =
  /(?:^| )(?:no|not|non|never|without|except|excluding|opt(?:ed)? ?out|لا|غير|بدون|دون)(?: |$)/u;
const shortestDate = 8;

export function mentionsAds(header: string) {
  const text = foldText(header);
  return adsWords.test(text) && !refusingWords.test(text);
}

function namesConsent(name: string) {
  return consentWords.test(foldText(name));
}

function saysAgreedToAds(header: string) {
  return mentionsAds(header) && (namesConsent(header) || agreeWord.test(foldText(header)));
}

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

function namesDate(name: string) {
  return dateWords.test(foldText(name));
}

function isOtherLeadField({ kind }: ColumnTarget, field: ColumnField | null) {
  return kind === 'name_part' || (field !== null && !isAboutAgreement(field));
}

function readUse(
  { header, holdsDates, target }: DescribedColumn,
  existingColumns: readonly ExistingColumn[],
) {
  const { field, name } = readTarget(target, existingColumns);
  const names = [header, name];
  const isConsent = names.some(namesConsent);
  const isDatedConsent = isConsent && (holdsDates || names.some(namesDate));
  const isOther = isOtherLeadField(target, field);
  return {
    isAsked: (field === 'agreed_to_ads_on' || isDatedConsent) && !saysAgreedToAds(header),
    isAbout: isAboutAgreement(field) || (isConsent && (holdsDates || !isOther)),
    field: target.kind === 'new' ? null : field,
  };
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
  return {
    asked: uses.flatMap(({ index, isAsked }) => (isAsked ? [index] : [])),
    about: uses.flatMap(({ index, isAbout }) => (isAbout ? [index] : [])),
    dateAt: findField('agreed_to_ads_on'),
    answerAt: findField('ads_agreement'),
  };
}

function findAnswerProblem(how: string | null, holdsAnswers: boolean) {
  const isGiven = how !== null && how.trim() !== '';
  if (isGiven && readAgreementAnswer(how) === null) {
    return 'Yes or no is not enough. Say how they agreed.';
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
