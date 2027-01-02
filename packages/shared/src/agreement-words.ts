import { foldText } from './lead-values.ts';

export type RefusalKind = 'given' | 'ended' | 'expires';

export function listWords(words: string) {
  return words.split(' ').map((word) => word.replaceAll('_', ' '));
}

function matchForms(forms: readonly string[]) {
  const words = forms.map((form) => form.replaceAll('*', '[^ ]*'));
  return new RegExp(`(?:^| )(?:${words.join('|')})(?= |$)`, 'u');
}

export function matchWords(...lists: readonly string[]) {
  return matchForms(lists.flatMap(listWords));
}

function isInsideWords(form: string) {
  return /^\*[\p{L}[\]]+\*$/u.test(form);
}

export function createWordFinder(...lists: readonly string[]) {
  const forms = lists.flatMap(listWords);
  const inside = forms.filter(isInsideWords).map((form) => form.replaceAll('*', ''));
  const words = matchForms(forms.filter((form) => !isInsideWords(form)));
  const parts = inside.length === 0 ? undefined : new RegExp(inside.join('|'), 'u');
  return (text: string) => parts?.test(text) === true || words.test(text);
}

const adsNames = 'ads advert* *اعلان*';
const platformNames = 'facebook instagram meta linkedin linked_in google tiktok snapchat';
const newsletterNames = 'newsletter* *نشرة*';
const channelNames = `${newsletterNames} sms text texts whatsapp whats_app calls phone push notification* email* mail mails mailing* message* messaging *واتس* *مكالم* *اتصال* *بريد* *ايميل* *رسايل* *رسالة* *مراسل*`;
const promotionNames =
  'marketing promo* offers remarketing retargeting custom_audience* *تسويق* *عروض* *استهداف*';
const reasonNames = [adsNames, channelNames, promotionNames, 'contact* *تواصل*'];
const permissionNames = 'permission* اذن الاذن باذن بالاذن';
const consentNames = 'consent* opt_in* opted_in* optin* optedin* *وافق*';

const ads = matchWords(adsNames);
const adsPlaces = matchWords(adsNames, platformNames);
const channels = matchWords(channelNames);
const reasons = matchWords(...reasonNames);
const topics = matchWords(...reasonNames, platformNames, 'call ad');
const promotions = matchWords(adsNames, promotionNames, newsletterNames);
const onlyPromotion = matchWords(
  ...reasonNames,
  'social media network networks custom audience audiences on for get gets active وسايل منصات شبكات مواقع الاجتماعي الاجتماعية سوشيال السوشيال ميديا على في اعادة يستخدم للاستخدام',
);
const consents = matchWords(consentNames);
const permissions = matchWords(permissionNames);
const agreementNames = `${consentNames} ${permissionNames} opt opts opted opting optout* optedout* subscri* unsub* agree* disagree* withdr* revo[ck]* *اشتراك* *مشترك* *انسح* *سحب*`;
const agreements = matchWords(agreementNames);
const agreementsOnly = new RegExp(agreements.source, 'gu');
const agreementsOrAds = matchWords(agreementNames, adsNames);
const acceptanceNames =
  'accept* allow* approv* permit* ok okay want* wish* interested receive receives receiving send can contactable signup* sign_up* signed_up preference* enabled use_for *قبول* *يقبل* *سماح* *سمح* *مسموح* *رغب* *راغب* *يريد* *تريد* *اريد* اقبل استقبل استلم *تلقى* *مهتم* *استقبال* *يستقبل* *استلام* *يستلم* *تلقي* *مصرح* *تصريح* *تفعيل* *مفعل*';
const acceptances = matchWords(acceptanceNames);
const states = matchWords('status *حالة*');
const keptOut = new Set(
  listWords(
    'ip id ids uuid url urls uri link links version source sources method page name names reference',
  ),
);

const refusedNames =
  'declin* refus* reject* deny* denied denies denial object objects objected objecting objection* suppress* blacklist* blocklist* *رفض* *رافض* *مرفوض*';
const leavingNames = `${refusedNames} withdr* revo[ck]* disagree* unsub* opt_out* opted_out* opts_out opting_out optout* optedout* oppos* exclud* retract* rescind* *ملغ* *الغ[ايىت]* *انسح* *سحب* *عترض* *تراجع* *مستبعد*`;
export const endingWords = `${leavingNames} cancel* remov* delet* terminat* deactivat* disabl* suspend* paus* inactiv* invalid* void* withh* stop* block* lapse* discontinu* abandon* eras* forget forbid* prohibit* ban banned barred halted ceased negative unapproved unauthori* unwilling lost missing expired ended off pending unconfirmed *حذف* *ازال* *توقف* *ايقاف* *استبعاد* *استثن* *مستثن* *محظور* *حظر* *ممنوع* *امتنع* *موقوف* *منته*`;
const negations =
  'not non never without except excluding cannot dnc [a-z]+n_t dont didnt doesnt isnt hasnt لا لم لن ولا ولم ليس* لست غير *عدم* بدون بلا دون';
export const notWords = `no ${negations}`;
const expiryNames =
  'expires expiry expiration expiring until valid_to valid_till end(?!_user) ends ending *انتها*';
const endingNames = [
  endingWords,
  'not_given not_granted not_obtained not_provided not_received not_valid',
];
const nots = matchWords(notWords);
const negated = matchWords(negations);
const endings = matchWords(...endingNames);
const leavings = matchWords(leavingNames);
const anyEndings = matchWords(...endingNames, expiryNames);
const startsWithNoOrFor = new RegExp(`^(?:no(?: more| any)?|for)${topics.source}`, 'u');
const leaveAlone = matchWords(
  refusedNames,
  'do_not dont don_t dnc exclude excluded no_ads no_marketing لا_تتصل لا_ترسل لا_تزعج عدم_الازعاج *مستبعد*',
);
const bothAnswers = matchWords(
  'yes_no no_yes yes_or_no no_or_yes y_n n_y true_false false_true 1_0 0_1 or_not نعم_لا لا_نعم نعم_او_لا نعم_ام_لا لا_او_نعم او_لا ام_لا',
);
const yeses = matchWords('yes نعم');
const accepted = matchWords(
  'yes accept* agree agrees agreed approved active enabled valid given granted on_off off_on any_time anytime نعم موافق اوافق مشترك اي_وقت',
);
const acceptedOrAds = matchWords(agreementNames, acceptanceNames, adsNames);
const optsIn = matchWords('opt_in* opted_in* optin* optedin* subscribe subscribed');
const hasOptedIn = matchWords('opted_in* optedin* subscribe subscribed');
const consentByOptOut = matchWords('opt_out_consent* opted_out_consent* optout_consent*');
const optsOut = matchWords('opt_out* opted_out* optout* optedout* in_out in_or_out unsub*');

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
  return foldText(header.replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2')).replaceAll(
    /(^| )e mail/g,
    '$1email',
  );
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
  return permissions.test(text) && (holdsDates || hasReason || dates.test(text));
}

function startsWithNot(text: string, words: RegExp) {
  const not = text.search(nots);
  return not !== -1 && not < text.search(words);
}

export function endsAgreement(header: string) {
  const text = fold(header);
  return startsWithNot(text, agreementsOrAds) || anyEndings.test(text);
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

function namesOnlyPromotion(text: string) {
  return promotions.test(text) && text.split(' ').every((word) => onlyPromotion.test(word));
}

function isAboutConsent(text: string) {
  return (
    [agreements, leaveAlone].some((words) => words.test(text)) ||
    namesOnlyPromotion(text) ||
    (reasons.test(text) && states.test(text)) ||
    (topics.test(text) &&
      [acceptances, anyEndings, negated, startsWithNoOrFor].some((words) => words.test(text)))
  );
}

export function mentionsAgreement(text: string) {
  const isDecision = acceptances.test(text) || leaveAlone.test(text);
  return agreements.test(text) || (promotions.test(text) && isDecision);
}

function takeOut(text: string, words: RegExp) {
  const every = new RegExp(words.source, 'gu');
  return { count: text.match(every)?.length ?? 0, rest: text.replaceAll(every, '') };
}

export function dropHelpers(text: string) {
  return text.replace(/^(?:(?:has|have|is|was)(?: been)?|تم) /, '');
}

function saysYesToo(text: string, rest: string) {
  const ownYes = optsOut.test(text) ? optsIn : hasOptedIn;
  return ownYes.test(rest) || accepted.test(rest);
}

export function isOnlyRefusal(text: string) {
  const left = takeOut(dropHelpers(text).replace(/^(?:do|does|did) (?=not )/, ''), leavings);
  const not = takeOut(left.rest, nots);
  return (
    left.count + not.count === 1 &&
    !(left.count > 0 && saysYesToo(text, left.rest)) &&
    !consentByOptOut.test(text) &&
    not.rest.replace(agreementsOnly, '').trim() === ''
  );
}

function saysNot(text: string) {
  const words = acceptedOrAds.test(text) ? acceptedOrAds : topics;
  const isPlain = leaveAlone.test(text) || startsWithNot(text, words);
  return isPlain && !yeses.test(text);
}

function spellsOutBoth(text: string) {
  return [bothAnswers, acceptances].some((words) => {
    const at = text.search(words);
    return at !== -1 && endings.test(text.slice(at));
  });
}

function saysBoth(text: string) {
  return (
    (optsIn.test(text) && optsOut.test(text)) ||
    (endings.test(text) && accepted.test(text)) ||
    (nots.test(text) && (anyEndings.test(text) || !saysNot(text)))
  );
}

function readKinds(text: string): readonly RefusalKind[] {
  const hasEnding = anyEndings.test(text);
  const end = hasEnding && !endings.test(text) ? 'expires' : 'ended';
  if (saysBoth(text)) {
    return ['given', end];
  }
  return hasEnding || nots.test(text) ? [end] : ['given'];
}

export function readHeaderKinds(header: string): readonly RefusalKind[] {
  const whole = fold(header);
  const words = whole.replaceAll(/(?:^| )[01٠١](?= |$)/g, '').trim();
  const text = words.replace(bothAnswers, '').trim();
  if (isKeptOut(text) || !isAboutConsent(text)) {
    return [];
  }
  const kinds = readKinds(text);
  const isBoth = [whole, words].some(spellsOutBoth);
  return isBoth && kinds[0] === 'ended' ? ['given', 'ended'] : kinds;
}
