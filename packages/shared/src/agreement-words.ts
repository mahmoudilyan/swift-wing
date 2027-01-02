import { foldText } from './lead-values.ts';

export type RefusalKind = 'given' | 'ended' | 'expires';

export function listWords(words: string) {
  return words.split(' ').map((word) => word.replaceAll('_', ' '));
}

export function matchWords(...lists: readonly string[]) {
  const forms = lists.flatMap(listWords).map((word) => word.replaceAll('*', '[^ ]*'));
  return new RegExp(`(?:^| )(?:${forms.join('|')})(?= |$)`, 'u');
}

const adsNames = 'ads advert* *اعلان*';
const platformNames = 'facebook instagram meta linkedin linked_in google tiktok snapchat';
const channelNames =
  'sms text texts whatsapp whats_app calls phone push notification* email* e_mail* mail mails mailing* newsletter* message* messaging *واتس* *مكالم* *اتصال* *بريد* *ايميل* *رسايل* *رسالة* *نشرة*';
const marketingNames = 'marketing promo* offers contact* *تسويق*';
const reasonNames = [adsNames, channelNames, marketingNames];
const consentNames = 'consent* opt_in* opted_in* optin* *وافق*';

const ads = matchWords(adsNames);
const adsPlaces = matchWords(adsNames, platformNames);
const channels = matchWords(channelNames);
const reasons = matchWords(...reasonNames);
const topics = matchWords(...reasonNames, platformNames, 'call');
const consents = matchWords(consentNames);
const agreementNames = `${consentNames} permission* opt opts opted opting optout* subscri* unsub* agree* disagree* withdr* revo[ck]* *اشتراك* *مشترك* *انسح* *سحب*`;
const agreements = matchWords(agreementNames);
const agreementsOrAds = matchWords(agreementNames, adsNames);
const acceptances = matchWords('accept* allow* approv* permit* ok okay *قبول* *يقبل*');
const keptOut = new Set(
  listWords(
    'ip id ids uuid url urls uri link links version source sources method page name names reference',
  ),
);

export const refusingWords =
  'withdr* revo[ck]* declin* refus* reject* deny denied denies denial disagree* unsub* opt_out* opted_out* opts_out opting_out optout* object objects objected objecting objection* oppos* cancel* remov* delet* terminat* deactivat* suspend* inactiv* stop* block* lapse* ended *رفض* *رافض* *مرفوض* *ملغ* *الغ[ايىت]* *انسح* *سحب* *عترض* *حذف* *ازال* *توقف* *ايقاف* *تراجع*';
export const notWords =
  'no not non never without except excluding cannot dnc [a-z]+n_t dont didnt doesnt isnt hasnt لا لم لن غير عدم بدون دون';
const expiryNames =
  'expires expiry expiration expiring until valid_to valid_till end(?!_user) ends ending *انتها*';
const endingNames = [
  refusingWords,
  'expired off invalid* missing withh* disabl* paus* lost void* not_given not_granted not_obtained not_provided not_received not_valid *منته* *عدم*',
];
const nots = matchWords(notWords);
const endings = matchWords(...endingNames);
const anyEndings = matchWords(...endingNames, expiryNames);
const startsWithNo = new RegExp(`^no(?: more| any)?${topics.source}`, 'u');
const leaveAlone = matchWords('do_not dont don_t dnc');
const notForTopic = matchWords('not never');
const bothAnswers = matchWords('yes_no yes_or_no no_yes');
const optsIn = matchWords('opt_in* opted_in* optin* subscribed');
const optsOut = matchWords('opt_out* opted_out* optout* in_out unsub*');

const dates = /date|time|(?:^| )(?:on|at|when|day|since)(?: |$)|تاريخ|يوم|وقت/u;
const plainAgreed = new Set(
  listWords(
    'agreed on at date time when day since the to they has have he she person customer user not no of is',
  ),
);
const plainAgreementToAds = new Set(
  listWords(
    'agree agreed agreement consent consented opt opted in optin permission to ads advertising advertisement advertisements adverts the their they of for social media network networks on at when day since date time datetime timestamp تاريخ يوم وقت موافقة الموافقة وافق وافقوا على الاعلانات اعلانات للاعلانات',
  ),
);

function fold(header: string) {
  return foldText(header.replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2'));
}

function hasOnly(text: string, words: ReadonlySet<string>) {
  return text.split(' ').every((word) => words.has(word));
}

export function namesDate(header: string) {
  return dates.test(fold(header));
}

export function namesOnlyOtherChannel(header: string) {
  const text = fold(header);
  return channels.test(text) && !adsPlaces.test(text);
}

export function namesAdsPlace(header: string) {
  const text = fold(header);
  return adsPlaces.test(text) && !channels.test(text);
}

export function namesConsent(header: string, holdsDates = false) {
  const text = fold(header);
  if (consents.test(text)) {
    return true;
  }
  const hasReason = reasons.test(text);
  if (/(?:^| )agreed(?: |$)/.test(text)) {
    return hasReason || hasOnly(text, plainAgreed);
  }
  return /(?:^| )permission/.test(text) && (holdsDates || hasReason || dates.test(text));
}

export function endsAgreement(header: string) {
  const text = fold(header);
  const not = text.search(nots);
  const isRefused = not !== -1 && not < text.search(agreementsOrAds);
  return isRefused || anyEndings.test(text);
}

export function mayBeAgreement(header: string) {
  return !endsAgreement(header) && !nots.test(fold(header));
}

export function mentionsAds(header: string) {
  const text = fold(header);
  return ads.test(text) && !channels.test(text) && mayBeAgreement(header);
}

export function saysAgreedToAds(header: string) {
  const text = fold(header);
  return hasOnly(text, plainAgreementToAds) && ads.test(text) && agreements.test(text);
}

function isKeptOut(text: string) {
  const words = text.split(' ');
  return [words[0], words.at(-1)].some((word = '') => keptOut.has(word));
}

function isAboutConsent(text: string) {
  return (
    [agreements, leaveAlone].some((words) => words.test(text)) ||
    (topics.test(text) &&
      [acceptances, anyEndings, notForTopic, startsWithNo].some((words) => words.test(text)))
  );
}

function readKinds(text: string): readonly RefusalKind[] {
  const hasEnding = anyEndings.test(text);
  const isNegated = nots.test(text);
  if (!hasEnding && !isNegated) {
    return ['given'];
  }
  const end = hasEnding && !endings.test(text) ? 'expires' : 'ended';
  const saysBoth = (hasEnding && isNegated) || (optsIn.test(text) && optsOut.test(text));
  return saysBoth ? ['given', end] : [end];
}

export function readRefusalKinds(header: string): readonly RefusalKind[] {
  const text = fold(header).replace(bothAnswers, '');
  return isKeptOut(text) || !isAboutConsent(text) ? [] : readKinds(text);
}
