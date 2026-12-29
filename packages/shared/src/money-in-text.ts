const dollarsPerUnit: Readonly<Partial<Record<string, number>>> = {
  $: 1,
  us$: 1,
  usd: 1,
  dollar: 1,
  دولار: 1,
  sar: 1 / 3.75,
  sr: 1 / 3.75,
  riyal: 1 / 3.75,
  ريال: 1 / 3.75,
  aed: 1 / 3.6725,
  dh: 1 / 3.6725,
  dhs: 1 / 3.6725,
  dirham: 1 / 3.6725,
  درهم: 1 / 3.6725,
  qar: 1 / 3.64,
  bhd: 1 / 0.376,
  omr: 1 / 0.3845,
  jod: 1 / 0.709,
};
const scales: Readonly<Partial<Record<string, number>>> = {
  k: 1e3,
  thousand: 1e3,
  ألف: 1e3,
  الف: 1e3,
  آلاف: 1e3,
  m: 1e6,
  mn: 1e6,
  mln: 1e6,
  million: 1e6,
  مليون: 1e6,
  ملايين: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
  مليار: 1e9,
  مليارات: 1e9,
};
const smallestSum = 10_000;
const largestDifference = 0.1;

const number = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const scale = 'thousand|million|billion|mln|mn|bn|k|m|b|ألف|الف|آلاف|مليون|ملايين|مليارات|مليار';
const signs = String.raw`us\$|[a-z]{1,2}\$|\$|€|£|₹`;
const codes = 'usd|sar|sr|aed|dhs|dh|qar|kwd|kd|bhd|omr|jod|eur|gbp|inr|egp|pkr';
const words =
  'dollar|riyal|dirham|dinar|euro|pound|rupee|دولار|ريال|درهم|دينار|جنيه|يورو|جنيه إسترليني';
const pattern = new RegExp(
  [
    String.raw`(?<![\p{L}\p{N}$.,])(?:(?<before>${signs}|(?:${codes})(?!\p{L})) ?)?`,
    String.raw`(?<![\p{N}.,])(?<digits>${number})(?:[ -]?(?<scale>${scale})(?![\p{L}]))?`,
    String.raw`(?:[ -]?(?<after>${codes}|${words})(?:s|ا|ًا|اً)?(?![\p{L}]))?`,
  ].join(''),
  'giu',
);

function writeLatinNumbers(text: string) {
  return text
    .replaceAll(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x06_60))
    .replaceAll('٫', '.')
    .replaceAll('٬', ',')
    .replaceAll(/\s/g, ' ');
}

type Money = { from: number; to: number; dollars: number | null };

type Groups = Partial<Record<string, string>>;

function readSum({ after, before, digits = '', scale: size = '' }: Groups) {
  const currency = (before ?? after)?.toLowerCase();
  const sum = Number(digits.replaceAll(',', '')) * (scales[size.toLowerCase()] ?? 1);
  if (currency === undefined || sum < smallestSum) {
    return undefined;
  }
  const rate = dollarsPerUnit[currency];
  return { dollars: rate === undefined ? null : Math.round(sum * rate) };
}

export function findMoney(title: string): Money[] {
  return [...writeLatinNumbers(title).matchAll(pattern)].flatMap(
    ({ 0: whole, groups = {}, index }) => {
      const sum = readSum(groups);
      return sum === undefined ? [] : [{ ...sum, from: index, to: index + whole.length }];
    },
  );
}

export function readDollars(title: string): number[] {
  const dollars = findMoney(title).flatMap((money) => money.dollars ?? []);
  return [...new Set(dollars)];
}

export function agreeOnAmount(left: number, right: number) {
  return Math.abs(left - right) <= largestDifference * Math.max(left, right);
}
