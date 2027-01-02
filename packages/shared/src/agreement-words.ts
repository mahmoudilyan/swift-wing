import { foldText } from './lead-values.ts';

export type RefusalKind = 'given' | 'ended' | 'expires';

const adsWords = /(?:^| )(?:ads|advert[a-z]*)(?: |$)|اعلان/u;
const platformWords = /(?:^| )(?:facebook|instagram|meta|linked ?in|google|tiktok|snapchat)(?: |$)/;
const phoneWords =
  /(?:^| )(?:sms|texts?|whats ?app|calls|phone|push|notifications?)(?: |$)|واتس|مكالم|اتصال/u;
const mailWords =
  /(?:^| )(?:e ?mails?|mails?|mailings?|newsletters?|messages?|messaging)(?: |$)|بريد|ايميل|رسايل|رسالة|نشرة/u;
const channelWords = new RegExp(`${phoneWords.source}|${mailWords.source}`, 'u');
const marketingWords = /(?:^| )(?:marketing|promot|promo|offers|contact)|تسويق/u;
const dateWords = /date|time|(?:^| )(?:on|at|when|day|since)(?: |$)|تاريخ|يوم|وقت/u;
const consentWords = /(?:^| )(?:consent|opt(?:ed)? ?in)|وافق/u;
const allowingWords = /(?:^| )(?:agree|accept|allow|permi|ok(?: |$)|okay|subscri)|وافق/;
const optOutWords = /(?:^| )opt(?:ed|s)? ?out(?: |$)/;
export const refusingStems =
  'withdr[ae]w|revo[ck]|declin|refus|unsubscri|disagree|رفض|رافض|مرفوض|ملغ|الغا|انسحاب';
const leavingWords = new RegExp(`${refusingStems}|سحب`, 'u');
const endingWords =
  /cancel|reject|expir|withh[eo]ld|terminat|deactivat|disabl|inactiv|suspend|paus|delet|(?:^| )(?:lost|void(?:ed)?|den(?:y|ied|ial)|remov(?:ed?|al)|end(?:s|ed|ing)?(?! user)|stop(?:s|ped)?|block(?:ed)?|object(?:ed|ion)?|lapsed?|until|valid (?:to|till)|not (?:given|granted|obtained|provided|received|valid))(?: |$)|عدم|انتها|منته|ملغ|توقف|ايقاف|ازالة|حذف|تراجع/u;
const expiryWords =
  /(?:^| )(?:expires|expir(?:y|ation|ing)|valid (?:to|till|until)|until|end(?:s|ing)?)(?= |$)|انتها\p{L}*/gu;
const notWords =
  /(?:^| )(?:no|not|non|never|without|except|excluding|[a-z]+n t|لا|لم|غير|بدون|دون)(?: |$)/u;
const aloneLeavingWords = /(?:^| )unsubscri(?:bed|ption)(?: |$)|الغاء الاشتراك/u;
const addressWords = /(?:^| )(?:links?|urls?)(?: |$)/;

const channelWord =
  '(?:sms|texts?|whats ?app|calls?|phone|push|notifications?|e ?mails?|mails?|newsletters?|messages?|messaging)';
const arabicMatter = '(?:ميزانية|سعر|اسعار|طلبات)';
const money = '(?:budgets?|spend(?:ing)?|(?:price|pricing)(?! (?:offer|alert|news|update|drop)))';
const orders = `(?:(?:online|${channelWord}) orders?|orders|prices)`;
const agreedTo = '(?:agree[ds]?|accept(?:s|ed)?|allow(?:s|ed)?|permit(?:s|ted)?|approve[ds]?)';
const turnedDown = '(?:declined?|refused?|rejected|revoked|withdr[ae]wn?)';
const sizes = '(?:(?:the|a|our|their|total|max|maximum|daily|weekly|monthly|yearly) )*';
const places = '(?:(?:ads?|advertising|marketing|campaign|meta|facebook|google|tiktok) )*';
const consentStems = 'consent|opt|permi|agree|accept|allow|subscri|unsubscri';
const otherMatter = new RegExp(
  [
    String.raw`(?:^| )(?:${agreedTo}|${turnedDown}) ${sizes}${places}${money}(?! (?:and|or) )(?= |$)`,
    String.raw`(?:^| )${agreedTo} (?:to|on) ${sizes}${money}(?! (?:and|or) )(?= |$)`,
    String.raw`(?:^|(?<!(?:^| )(?:ads|advertising|marketing)) )(?:${agreedTo}(?: to)?|(?:consent(?:s|ed)?|permission) to|${turnedDown}) ${sizes}${orders}(?! (?:and|or) )(?= |$)`,
    String.raw`^(?:(?!${consentStems})\p{L}+ )*${money}(?: (?:for|of) ${places.slice(0, -1)})? ?(?:${agreedTo}|${turnedDown})$`,
    String.raw`^(?:(?!${consentStems}|ads|advert|marketing|promo)\p{L}+ )*${orders} (?:${agreedTo}|${turnedDown})$`,
    String.raw`وافق\p{L}* على (?:استقبال |استلام )?(?:ال)?${arabicMatter}(?= |$)(?! و)`,
    String.raw`${arabicMatter}(?: \p{L}+){0,2} (?:ال)?(?:موافق|متفق) علي(?:ه|ها)(?= |$)`,
  ].join('|'),
  'u',
);
const withdrawal = String.raw`(?:opt(?:ed|s)? ?out|withdr[ae]w\p{L}*|revo[ck]\p{L}*|refus\p{L}*|unsubscri\p{L}*|cancel\p{L}*|objection|removal)`;
const howItReached = new RegExp(
  [
    `(?:^| )(?:by|via|on|over|through|per|using) (?:(?:a|an|the|our) )?${channelWord}(?:(?: and| or)? ${channelWord})*(?= |$)`,
    `(?:^| )${channelWord} orders?(?= |$)`,
    `(?<=(?:^| )${withdrawal}) (?:(?:${channelWord} )?(?:notifications?|texts?|messages?)|${channelWord}(?= (?:received|sent|date|on|at)(?: |$)))(?= |$)`,
    `(?<=(?:^| )(?:consent|permission) (?:withdrawn|revoked|declined|refused)) ${channelWord}(?= |$)`,
    `(?:^|(?<!push) )(?:notification|text|message)(?= (?:(?:of|about|with|for) )?${withdrawal}(?: |$))`,
    String.raw`(?:عبر|بواسطة|خلال|طريق) \p{L}*(?:واتس|مكالم|اتصال|بريد|ايميل|رسايل|رسالة|نشرة)\p{L}*`,
    'رسالة (?=سحب|الغاء|رفض|انسحاب)',
  ].join('|'),
  'gu',
);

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

const agreementWords =
  /(?:^| )(?:consent|opt|permission|subscri|unsubscri|agree|ads|advert|marketing|promo|offers)|وافق|انسحاب|اشتراك|اعلان/u;
const onlyWithdrawal = new RegExp(
  `^(?:(?:${[...plainAgreed].join('|')}|received|sent|${turnedDown}|${withdrawal})(?: |$))+$`,
  'u',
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

function readWhat(header: string) {
  const text = fold(header);
  const what = text.replaceAll(howItReached, ' ').replaceAll(/ +/g, ' ').trim();
  return agreementWords.test(what) || onlyWithdrawal.test(what) ? what : text;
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

export function namesPhone(header: string) {
  return phoneWords.test(fold(header));
}

export function isOnlyForOtherChannel(header: string) {
  return channelWords.test(readWhat(header)) && !namesAds(fold(header));
}

export function isOnlyForPhone(header: string) {
  const what = readWhat(header);
  return phoneWords.test(what) && !mailWords.test(what) && !namesAds(fold(header));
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
    return hasOnly(text, plainAgreed) || (namesReason(text) && !otherMatter.test(text));
  }
  const isPermission = /(?:^| )permission/.test(text);
  return isPermission && (holdsDates || namesReason(text) || dateWords.test(text));
}

function beginsWithNot(text: string) {
  const not = notWords.exec(text);
  const what = /(?:^| )(?:consent|opt|agree|permi|ads|advert)|وافق|اعلان/u.exec(text);
  return not !== null && what !== null && not.index < what.index;
}

function namesEnd(text: string) {
  return (
    leavingWords.test(text) ||
    endingWords.test(text) ||
    optOutWords.test(text) ||
    beginsWithNot(text)
  );
}

export function endsAgreement(header: string) {
  return namesEnd(fold(header));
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

function readEndKind(text: string) {
  return namesEnd(text) && !namesEnd(text.replaceAll(expiryWords, ' ')) ? 'expires' : 'ended';
}

export function readRefusalKind(header: string): RefusalKind | undefined {
  const text = fold(header);
  if (addressWords.test(text) || otherMatter.test(text)) {
    return undefined;
  }
  const isGiven = givesAgreement(header);
  const isChoice = /(?:^| )opt(?:ed)? ?in/.test(text) && /(?:^| )(?:opt(?:ed)? ?)?out/.test(text);
  if (isChoice || (isGiven && !endsAgreement(header))) {
    return 'given';
  }
  return isGiven || leavesAgreement(text) ? readEndKind(text) : undefined;
}
