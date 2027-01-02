import { foldText } from './lead-values.ts';

export const agreementDateOrders = ['day_first', 'month_first'] as const;
export type AgreementDateOrder = (typeof agreementDateOrders)[number];
export type AgreementDate = { on: string } | { problem: 'not_a_date' | 'two_ways' | 'future' };

type DateReadings = { dayFirst?: string | undefined; monthFirst?: string | undefined };
type WrittenDay = Partial<Record<'day' | 'month' | 'year', string | undefined>>;

const earliestYear = 2000;
const firstTimeZoneMs = 14 * 3_600_000;
const monthNames = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

const timeOfDay = String.raw`(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?: ?[ap]m)?`;
const timeZone = String.raw`(?: ?(?:z|utc|gmt|[+-]\d{2}(?::?\d{2})?))?`;
const end = `(?:(?:t|,? )${timeOfDay}${timeZone})?$`;
const ordinal = '(?:st|nd|rd|th)?';
const yearLast = new RegExp(
  String.raw`^(?<first>\d{1,2})([-/.])(?<second>\d{1,2})\2(?<year>\d{4})${end}`,
);
const oneWayForms = [
  String.raw`^(?<year>\d{4})([-/.])(?<month>\d{1,2})\2(?<day>\d{1,2})${end}`,
  String.raw`^(?<day>\d{1,2})${ordinal}[- ](?<month>[a-z]+)\.?,?[- ](?<year>\d{4})${end}`,
  String.raw`^(?<month>[a-z]+)\.? (?<day>\d{1,2})${ordinal},? (?<year>\d{4})${end}`,
].map((form) => new RegExp(form));

const shortForms: readonly [RegExp, string][] = [
  [/^(?<year>\d{4})(?<month>\d{2})(?<day>\d{2})(?=$|[ t])/, '$<year>-$<month>-$<day>'],
  [
    /^(?<first>\d{1,2})(?<mark>[-/.])(?<second>\d{1,2})\k<mark>(?<year>\d{2})(?=$|[ ,])/,
    '$<first>/$<second>/20$<year>',
  ],
  [/^(?<date>\d{2}-\d{1,2}-\d{1,2})(?=$|[ t])/, '20$<date>'],
  [
    /^(?<day>\d{1,2}(?:st|nd|rd|th)?[- ][a-z]+\.?,?[- ]|[a-z]+\.? \d{1,2}(?:st|nd|rd|th)?,? )(?<year>\d{2})(?=$|[ ,])/,
    '$<day>20$<year>',
  ],
];
const monthForms = [
  /^(?<month>\d{1,2})[-/. ](?<year>\d{4})$/,
  /^(?<year>\d{4})[-/. ](?<month>\d{1,2})$/,
  /^(?<month>[a-z]{3,9})\.?[-/, ]*(?<year>20\d{2})$/,
  /^(?<month>\d{1,2})[-/](?<short>[2-9]\d)$/,
  /^(?<month>[a-z]{3,9})\.?[-/ ]'?(?<short>[2-9]\d)$/,
  /^(?<year>20\d{2})$/,
];
const firstSerialDay = Date.UTC(1899, 11, 30);
const dayMs = 86_400_000;
const lengths =
  /(?:^| )\d+ ?(?:(?:d|w|m|y|mos?|yrs?|days?|weeks?|months?|years?)(?= |$)|(?:يوم|ايام|اسبوع|اسابيع|شهر|شهور|اشهر|سن|عام|اعوام)\p{L}*)/gu;
const past = /(?:^| )ago(?: |$)|منذ|قبل/u;

function foldDate(value: string) {
  return value
    .normalize('NFKC')
    .replaceAll(/\p{Cf}/gu, '')
    .replaceAll(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) % 16))
    .replaceAll(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function readMonth(month: string) {
  const index = monthNames.findIndex(
    (name) =>
      month === name || month === name.slice(0, 3) || (month === 'sept' && name === 'september'),
  );
  return index === -1 ? Number(month) : index + 1;
}

function toDay({ year = '', month = '', day = '' }: WrittenDay) {
  const monthIndex = readMonth(month) - 1;
  const date = new Date(Date.UTC(Number(year), monthIndex, Number(day)));
  const isReal =
    Number(year) >= earliestYear &&
    date.getUTCMonth() === monthIndex &&
    date.getUTCDate() === Number(day);
  return isReal ? date.toISOString().slice(0, 10) : undefined;
}

export function readDateReadings(value: string): DateReadings {
  const text = foldDate(value);
  const { first, second, year } = yearLast.exec(text)?.groups ?? {};
  const written = oneWayForms.map((form) => form.exec(text)?.groups).find(Boolean);
  const only = written === undefined ? undefined : toDay(written);
  return {
    dayFirst: only ?? toDay({ year, month: second, day: first }),
    monthFirst: only ?? toDay({ year, month: first, day: second }),
  };
}

function readLastOfMonth(text: string) {
  const {
    month = 'december',
    year,
    short,
  } = monthForms.map((form) => form.exec(text)?.groups).find(Boolean) ?? { month: '' };
  const number = readMonth(month);
  const full = year ?? `20${short ?? ''}`;
  return number >= 1 && number <= 12 && Number(full) >= earliestYear
    ? [new Date(Date.UTC(Number(full), number, 0)).toISOString().slice(0, 10)]
    : [];
}

function readSerialDay(text: string) {
  const days = /^\d{5}(?=$|\.\d+$)/.exec(text)?.[0];
  const day = new Date(firstSerialDay + Number(days ?? 0) * dayMs).toISOString().slice(0, 10);
  return day >= `${String(earliestYear)}-01-01` && day < '2100-01-01' ? [day] : [];
}

export function readLastDays(value: string) {
  const text = foldDate(value);
  const written = [
    text,
    ...shortForms.flatMap(([form, day]) => (form.test(text) ? [text.replace(form, day)] : [])),
  ];
  const days = written.flatMap((day) => Object.values(readDateReadings(day)));
  return [
    ...days.filter((day) => day !== undefined),
    ...readLastOfMonth(text),
    ...readSerialDay(text),
  ];
}

export function mayHoldPastDay(value: string, now: Date) {
  const text = foldText(foldDate(value));
  const years = text.match(/(?<!\d)\d{4}(?!\d)/g) ?? [];
  const isToCome =
    years.length > 0 &&
    years.every((year) => year.startsWith('20') && Number(year) > now.getUTCFullYear());
  return !isToCome && /\d/.test(past.test(text) ? text : text.replaceAll(lengths, ' '));
}

export function isEmptyDate(value: string) {
  const text = foldDate(value).replace(/^(\d{4})(\d{2})(\d{2})(?=$|[ t])/, '$1-$2-$3');
  const [date = ''] = /^\d{1,4}([-/.])\d{1,2}\1\d{1,4}(?=$|[ t])/.exec(text) ?? [];
  return date.split(/[-/.]/).some((part) => /^(?:0+|0001|1899|1900|1970)$/.test(part));
}

export function hasStarted(day: string, now: Date) {
  return day <= new Date(now.getTime() + firstTimeZoneMs).toISOString().slice(0, 10);
}

export function readAgreementDate(
  value: string,
  { order, now }: { order: AgreementDateOrder | null; now: Date },
): AgreementDate {
  const { dayFirst, monthFirst } = readDateReadings(value);
  const only = dayFirst ?? monthFirst;
  if (only === undefined) {
    return { problem: 'not_a_date' };
  }
  const hasTwo = dayFirst !== undefined && monthFirst !== undefined && dayFirst !== monthFirst;
  if (hasTwo && order === null) {
    return { problem: 'two_ways' };
  }
  const on = hasTwo && order === 'month_first' ? monthFirst : only;
  return hasStarted(on, now) ? { on } : { problem: 'future' };
}
