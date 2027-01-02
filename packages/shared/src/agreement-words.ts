import { foldText } from './lead-values.ts';

const adsWords = /(?:^| )(?:ads|advert[a-z]*)(?: |$)|اعلان/u;
const platformWords = /(?:^| )(?:facebook|instagram|meta|linked ?in|google|tiktok|snapchat)(?: |$)/;
const channelWords =
  /(?:^| )(?:e ?mails?|mails?|mailings?|newsletters?|sms|texts?|messages?|messaging|whats ?app|calls|phone|push|notifications?)(?: |$)|بريد|ايميل|رسايل|رسالة|نشرة|واتس|مكالم|اتصال/u;
const marketingWords = /(?:^| )(?:marketing|promot|promo|offers|contact)|تسويق/u;
const dateWords = /date|time|(?:^| )(?:on|at|when|day|since)(?: |$)|تاريخ|يوم|وقت/u;
const consentWords = /(?:^| )(?:consent|opt(?:ed)? ?in)|وافق/u;
const allowingWords = /(?:^| )(?:agree|accept|allow|permi|ok(?: |$)|okay|subscri)|وافق/;
const optOutWords = /(?:^| )opt(?:ed|s)? ?out(?: |$)/;
const leavingWords = /withdr[ae]w|revo[ck]|declin|refus|unsubscri|disagree|سحب|رفض|الغا|انسحاب/u;
const endingWords =
  /cancel|reject|expir|withh[eo]ld|(?:^| )(?:den(?:y|ied|ial)|remov(?:ed?|al)|end(?:s|ed|ing)?(?! user)|stop(?:s|ped)?|block(?:ed)?|object(?:ed|ion)?|lapsed?|until|valid (?:to|till)|not (?:given|granted|obtained|provided|received|valid))(?: |$)|عدم|انتها|منته|ملغ|توقف|تراجع/u;
const notWords =
  /(?:^| )(?:no|not|non|never|without|except|excluding|[a-z]+n t|لا|لم|غير|بدون|دون)(?: |$)/u;
const aloneLeavingWords = /(?:^| )unsubscri(?:bed|ption)(?: |$)|الغاء الاشتراك/u;
const addressWords = /(?:^| )(?:links?|urls?)(?: |$)/;

const plainAgreed = new Set(
  'agreed on at date time when day since the to they has have he she person customer user not no of is'.split(
    ' ',
  ),
);
const plainAgreementToAds = new Set(
  [
    'agree agreed agreement consent consented opt opted in optin permission',
    'to ads advertising advertisement advertisements adverts the their they of for',
    'social media network networks on at when day since date time datetime timestamp',
    'تاريخ يوم وقت موافقة الموافقة وافق وافقوا على الاعلانات اعلانات للاعلانات',
  ].flatMap((words) => words.split(' ')),
);

function fold(header: string) {
  return foldText(header.replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2'));
}

function hasOnly(text: string, words: ReadonlySet<string>) {
  return text.split(' ').every((word) => words.has(word));
}

function namesAds(text: string) {
  return adsWords.test(text) || platformWords.test(text);
}

function namesReason(text: string) {
  return adsWords.test(text) || channelWords.test(text) || marketingWords.test(text);
}

export function namesDate(header: string) {
  return dateWords.test(fold(header));
}

export function namesOnlyOtherChannel(header: string) {
  const text = fold(header);
  return channelWords.test(text) && !namesAds(text);
}

export function namesAdsPlace(header: string) {
  const text = fold(header);
  return namesAds(text) && !channelWords.test(text);
}

export function namesConsent(header: string, holdsDates = false) {
  const text = fold(header);
  if (consentWords.test(text)) {
    return true;
  }
  if (/(?:^| )agreed(?: |$)/.test(text)) {
    return hasOnly(text, plainAgreed) || namesReason(text);
  }
  const isPermission = /(?:^| )permission/.test(text);
  return isPermission && (holdsDates || namesReason(text) || dateWords.test(text));
}

function beginsWithNot(text: string) {
  const not = notWords.exec(text);
  const what = /(?:^| )(?:consent|opt|agree|permi|ads|advert)|وافق|اعلان/u.exec(text);
  return not !== null && what !== null && not.index < what.index;
}

export function endsAgreement(header: string) {
  const text = fold(header);
  return (
    leavingWords.test(text) ||
    endingWords.test(text) ||
    optOutWords.test(text) ||
    beginsWithNot(text)
  );
}

export function mayBeAgreement(header: string) {
  return !endsAgreement(header) && !notWords.test(fold(header));
}

export function mentionsAds(header: string) {
  const text = fold(header);
  return adsWords.test(text) && !channelWords.test(text) && mayBeAgreement(header);
}

export function saysAgreedToAds(header: string) {
  const text = fold(header);
  return (
    hasOnly(text, plainAgreementToAds) &&
    adsWords.test(text) &&
    (consentWords.test(text) || allowingWords.test(text))
  );
}

function givesAgreement(header: string) {
  const text = fold(header);
  const isAllowed = namesReason(text) && allowingWords.test(text);
  return namesConsent(header) || isAllowed || /^permissions?$/.test(text);
}

function leavesAgreement(text: string) {
  return (
    aloneLeavingWords.test(text) ||
    optOutWords.test(text) ||
    (namesReason(text) && leavingWords.test(text))
  );
}

export function readRefusalKind(header: string): 'given' | 'ended' | undefined {
  const text = fold(header);
  if (addressWords.test(text)) {
    return undefined;
  }
  const isGiven = givesAgreement(header);
  const isChoice = /(?:^| )opt(?:ed)? ?in/.test(text) && /(?:^| )(?:opt(?:ed)? ?)?out/.test(text);
  if (isChoice || (isGiven && !endsAgreement(header))) {
    return 'given';
  }
  return isGiven || leavesAgreement(text) ? 'ended' : undefined;
}
