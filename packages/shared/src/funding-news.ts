import { foldText, findCountryCode, withoutCompanyForm } from './lead-values.ts';
import { findMoney } from './money-in-text.ts';

export type NewsArticle = { title: string; publisher: string; link: string; publishedAt: Date };

const mostListedNames = 5;
const longestName = 80;
const money = '¤';
const hyphen = '‿';
const arabCountries: ReadonlySet<string> = new Set(
  'AE BH DZ EG IQ JO KW LB LY MA MR OM PS QA SA SD SY TN YE'.split(' '),
);
const sharedEndings: ReadonlySet<string> = new Set('com co net org edu gov'.split(' '));

const joinWords = (words: string) => words.replaceAll(/\s+/g, '|');

const between = joinWords(
  's has have just also now today officially successfully quietly reportedly app group holding holdings technologies technology finance company startup platform inc',
);
const raising = joinWords('raises raised raising');
const receiving = joinWords(
  'secures secured closes closed lands landed bags bagged nets netted gets got receives received snags snagged scores scored completes completed wins won attracts attracted obtains obtained announces announced',
);
const investing = joinWords(
  'invests invested investment leads led joins joined backs backed participates participated injects injected pours poured funds funded',
);
const otherThings =
  /^(?:\S+ ){0,3}(?:outlook|guidance|forecasts?|targets?|prices?|fees?|rates?|risks?|concerns?|questions?|awareness|alarms?|salary|salaries|wages|stakes?|dividends?|bar|doubts?|fears?|eyebrows|contracts?|license|licence|charity)(?: |$)/;
const namedRound = String.raw`(?:series [a-j]\d?|(?:pre )?seed (?:round|funding|investment|extension)|pre seed|funding round|investment round)`;
const roundOrFunds = new RegExp(
  `(?:^| )(?:${namedRound}|seed|funding|financing|fundraise|fundraising|round)(?: |$)`,
);
const anyFunds = new RegExp(
  `(?:^| )(?:${namedRound}|seed|funding|financing|fundraise|round|investment|capital|loan|debt|facility|bridge|backing|valuation|investors?)(?: |$)`,
);
const contract = /(?:^| )(?:contracts?|orders?|tenders?|deals? with)(?: |$)/;
const takingSum = new RegExp(
  `^(?:${joinWords('secures secured lands landed bags bagged closes closed')})$`,
);
const sumAlone = new RegExp(
  `^(?:(?:${joinWords('another over nearly almost about around')}|more than|up to) )?${money}(?: (?:${joinWords('to from led as at after amid ahead while for with by , :')}) .+)?$`,
);
const otherSum =
  / (?:from (?:[^ ,:]+ ){0,3}(?:sales?|exit|stakes?|customers)|for (?:[^ ,:]+ ){0,3}(?:funds?|projects?|stakes?))(?: |$)/;

const arabicRaising = joinWords('تجمع جمعت يجمع جمع');
const arabicReceiving = joinWords(
  'تحصل حصلت يحصل حصل حصول تغلق اغلقت يغلق اغلق اغلاق تستقطب استقطبت استقطاب تومن امنت تنهي انهت تتلقي تلقت تكمل اكملت',
);
const arabicOthers = joinWords('بمشاركه بقياده بدعم بتمويل باستثمار بمساهمه من');
const arabicPlan = new RegExp(
  `(?:^| )و?(?:${joinWords('تعتزم يعتزم تسعي يسعي تخطط يخطط تدرس يدرس تنوي ينوي تستعد يستعد تستهدف يستهدف')}) (?:(?!بعد )[^ :]+ ){0,3}(?:ال|لل|[لب])?(?:${arabicRaising}|${arabicReceiving})(?: |$)`,
);
const arabicFunds =
  /(?:^| )[وبلفك]?(?:ال)?(?:تمويل|تمويلا|تمويليه|جوله|جولتها|استثمار|استثمارا|استثماريه)(?: |$)/;
const arabicRound = /(?:^| )[وبلفك]?(?:ال)?(?:جوله|جولتها)(?: |$)|(?:علي|جمع) تمويل/;

function foldNews(text: string) {
  return text
    .normalize('NFKD')
    .replaceAll(/[\p{M}\u0640]/gu, '')
    .toLowerCase()
    .replaceAll('ة', 'ه')
    .replaceAll('ى', 'ي')
    .replaceAll(/['’`]s(?![\p{L}\p{N}])/gu, ' s')
    .replaceAll(/(?<=[\p{L}\p{N}])[-\u2010\u2011](?=[\p{L}\p{N}])/gu, hyphen)
    .replaceAll(/[,،]/g, ' , ')
    .replaceAll(/[:;|!?\u2013\u2014]|\s-\s/g, ' : ')
    .replaceAll(/[^\p{L}\p{N}‿¤,:]+/gu, ' ')
    .trim();
}

function markMoney(title: string) {
  let marked = '';
  let end = 0;
  for (const { from, to } of findMoney(title)) {
    marked += `${title.slice(end, from)} ${money} `;
    end = to;
  }
  return marked + title.slice(end);
}

function escapeName(name: string) {
  return foldNews(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '')
    .join(`[ ${hyphen}]`);
}

function takesSum(verb: string, text: string) {
  return takingSum.test(verb) && sumAlone.test(text) && !otherSum.test(text);
}

function hasFunds(verb: string, rest: string) {
  if (otherThings.test(rest.split(money)[0] ?? '')) {
    return false;
  }
  const text = rest.replaceAll(hyphen, ' ');
  if (new RegExp(`^(?:${raising})$`).test(verb)) {
    return text.includes(money) || anyFunds.test(text);
  }
  return (
    !contract.test(text) &&
    ((text.includes(money) ? anyFunds : roundOrFunds).test(text) || takesSum(verb, text))
  );
}

function saysCompanyRaised(text: string, name: string) {
  const filler = `(?: (?:${between}))*`;
  const pattern = new RegExp(
    `(?:^| )${name}${filler}(?: , [^,:]{1,100} ,)?${filler} (?<verb>${raising}|${receiving}) (?<rest>.+)$`,
  );
  const { rest = '', verb = '' } = pattern.exec(text)?.groups ?? {};
  return verb !== '' && hasFunds(verb, rest);
}

function namesRoundOfCompany(text: string, name: string) {
  const plain = text.replaceAll(hyphen, ' ');
  return [
    `(?:^| )${name}(?: s)? ${money} (?:[^ ,:]+ ){0,2}(?:${namedRound}|round|funding|financing)(?: |$)`,
    `(?:^| )${name}(?: s)?(?: new)? ${namedRound}(?: |$)`,
  ].some((pattern) => new RegExp(pattern).test(plain));
}

function saysOthersInvested(text: string, name: string) {
  const described = `(?:[^ ,:]+ ){0,3}`;
  const invested = `(?:^| )(?:${investing}) `;
  return [
    `${invested}(?:[^:]* )?(?:${money}|${namedRound}) (?:[^:]* )?(?:in|into|for) ${described}${name}(?: |$)`,
    `${invested}(?:in |into )?${described}${name} (?:[^:]* )?${money}(?: |$)`,
  ].some((pattern) => new RegExp(pattern).test(text));
}

function saysSoInArabic(text: string, name: string) {
  const verbs = `${arabicRaising}|${arabicReceiving}`;
  const company = `(?<!(?:${arabicOthers}) )[وبلفك]?${name}`;
  const isSaid = [
    `(?:^| )${company} (?:[^ :]+ ){0,6}(?:${verbs})(?: |$)`,
    `(?:^| )[وبلفك]?(?:${verbs}) (?:(?!(?:${arabicOthers}) )[^ :]+ ){0,4}${company}(?: |$)`,
  ].some((pattern) => new RegExp(pattern).test(text));
  const hasSum = text.includes(money);
  const isGathered = new RegExp(`(?:^| )(?:${arabicRaising})(?: |$)`).test(text);
  return (
    isSaid &&
    !arabicPlan.test(text) &&
    (hasSum
      ? isGathered || arabicFunds.test(text)
      : arabicFunds.test(text) && arabicRound.test(text))
  );
}

export function isFundingHeadline(title: string, names: readonly string[]) {
  const text = foldNews(markMoney(title));
  return names
    .map(escapeName)
    .some(
      (name) =>
        name !== '' &&
        [saysCompanyRaised, namesRoundOfCompany, saysOthersInvested, saysSoInArabic].some((says) =>
          says(text, name),
        ),
    );
}

export function withoutPublisher(title: string, publisher: string) {
  const ending = ` - ${publisher}`;
  return publisher !== '' && title.endsWith(ending) ? title.slice(0, -ending.length) : title;
}

function cleanName(name: string) {
  const words = name.replaceAll(/\s+/g, ' ').trim();
  return withoutCompanyForm(words.replace(/^(?:شركة|مؤسسة|مجموعة) /u, ''));
}

function isArabic(text: string) {
  return /\p{Script=Arabic}/u.test(text);
}

function splitScripts(name: string) {
  const words = name.split(' ');
  const others = words.filter((word) => !isArabic(word)).join(' ');
  return isArabic(name) && /\p{L}/u.test(others)
    ? [others, words.filter(isArabic).join(' ')]
    : [name];
}

function listNames(listed: string) {
  const names = listed
    .replaceAll(/["“”«»\p{Cc}\p{Bidi_Control}]+/gu, ' ')
    .split(/[|｜()]|\s[-–—]\s|(?<=\p{L}{2} ?)\/(?= ?\p{L}{2})/u)
    .flatMap((part) => splitScripts(cleanName(part)))
    .filter((name) => name !== '');
  const [first = ''] = names;
  return [first, ...names.filter((name) => isArabic(name) !== isArabic(first)).slice(0, 1)];
}

function nameByAddress(domain: string) {
  const labels = domain.split('.').slice(0, -1);
  if (labels.length > 1 && sharedEndings.has(labels.at(-1) ?? '')) {
    labels.pop();
  }
  return labels.length === 1 ? labels : [];
}

export function chooseCompanyNames(domain: string, listed: readonly string[]): string[] {
  const seen = new Set(['', foldText(domain)]);
  const isNew = (name: string) => {
    const folded = foldText(name);
    const isUnseen = !seen.has(folded) && name.length <= longestName;
    seen.add(folded);
    return isUnseen;
  };
  const names = listed.flatMap(listNames).filter(isNew).slice(0, mostListedNames);
  const known = new Set(names.map(foldText));
  return [...names, ...nameByAddress(domain).filter((name) => !known.has(foldText(name)))];
}

export function chooseNewsCountry(domain: string, listed: readonly string[]): string | null {
  const known = listed.flatMap((country) => findCountryCode(country) ?? []);
  const code = known[0] ?? domain.split('.').at(-1)?.toUpperCase() ?? '';
  return arabCountries.has(code) ? code : null;
}
