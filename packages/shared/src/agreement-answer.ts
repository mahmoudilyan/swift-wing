import { refusingStems } from './agreement-words.ts';
import { foldText, isBlank } from './lead-values.ts';

const noWords: readonly string[] = ['no', 'n', 'false', '0', 'لا'];
const yesWords: readonly string[] = ['yes', 'y', 'true', '1', 'نعم'];
const crosses = /[✗✘✖❌🚫☐]/u;
const endsWithZero = /(?<!\d\s*)[:=]\s*0+\s*$/;
const onlyCrosses = /^(?:[✗✘✖❌🚫☐\s]|\uFE0F)+$/u;
const clauseEnd = /[.,;:=()[\]|/\n،؛–—]| - /u;

const stop = '(?= |$)';
const clauseStop = '(?= ,|$)';
const helper = '(?:do|does|did|has|have|had|is|are|was|were|will|would|could|can|been)';
const not = String.raw`(?:${helper} )?(?:not|never|cannot|(?:do|does|did|has|have|had|is|are|was|were|wo|would|could|ca)n ?t)`;
const refusing = String.raw`${refusingStems}|reject|(?<!as )oppos(?!it)|object(?!iv)|den(?:y|ie)|opt(?:ed|s)? ?out|انسحب|الغ[يىت]|(?:^| )سحبت?(?= ,|$)|سحب\p{L}* (?:ال)?موافق|عترض`;
const ending = 'expir|cancel|terminat|deactivat|suspend';
const condition = 'condition|purchase|obligation|pressure|strings|pre ?(?:ticked|checked|selected)';
const noun =
  'objections?|withdrawals?|refusals?|revocations?|cancellations?|expir(?:y|ation)|end(?= dates?)';
const negated = String.raw`(?:^| )${not}(?: (?:yet|be|been|ever|a|an|any))*`;
const arabicNot = String.raw`(?:^| )(?:لم|لا|غير|بدون)(?: يتم| يكن| اي)?`;
const taken = '(?:withdrawn|revoked|refused|cancelled|canceled)';

const endsNothing = [
  String.raw`${negated}(?: (?:${refusing}|${ending})\p{L}*)+`,
  `(?:^| )(?:no|without)(?: any)? (?:${noun})(?: dates?)?${stop}`,
  String.raw`${arabicNot} \p{L}*(?:رفض|رافض|سحب|ملغ|يلغ|الغا|اعتراض|عترض|مانع|نته)\p{L}*(?: الموافقة)?`,
  String.raw`(?:^| )(?:until|unless) (?:\p{L}+ )?${taken}${stop}`,
].join('|');
const agreeWord = '(?:accept|agree|allow|approve|opt in)';
const refuseWord = '(?:reject|decline|refuse|deny|disagree|opt out)';
const between = '(?: all)?(?: buttons?)? (?:and|or) (?:an? |the )?';
const namedChoice = String.raw`(?:^|(?<!(?:^| )(?:no|not|never|cannot|t)) )(?:${agreeWord}${between}${refuseWord}|${refuseWord}${between}${agreeWord}|yes or no)(?: all)?${stop}`;
const afterWay =
  '(?<=(?:^| )(?:box|form|page|yes|ok|agreed|accepted|signed|ticked|checked|consented|opted in)(?: [^]{0,60})?(?: ,| and| but) )(?<!(?:^| )ads(?: ,| and| or)* )';
const channel = '(?:sms|texts?|calls|phone|push|whats ?app)(?: ads| marketing)?';
const sideNote = [
  `${channel}(?: ,)? no`,
  String.raw`(?:they |he |she )?${not} (?:tick|check|agree|accept|want|consent|opt|subscrib|sign)\p{L}*(?: (?:the|our|any|to|for|in|up))* ${channel}(?: (?:and|or) ${channel})*(?: box)?`,
  'no longer (?:online|live|used|in use|available|public|published)',
  'no double opt in(?: (?:needed|required|used))?',
].join('|');

const notEnding = new RegExp(endsNothing, 'gu');
const harmless = new RegExp(
  [
    endsNothing,
    String.raw`${negated}(?: (?:${condition})\p{L}*)+`,
    String.raw`(?:^| )(?:no|without)(?: any)? (?:${condition})\p{L}*${stop}`,
    String.raw`${arabicNot} \p{L}*(?:شرط|شروط|مشروط)\p{L}*`,
    String.raw`(?:^| )(?:be|if) (?:\p{L}+ )?${taken}${stop}`,
    String.raw`(?:^| )(?:if|unless) [^,]*`,
    namedChoice,
    `${afterWay}(?:${sideNote})${clauseStop}`,
  ].join('|'),
  'gu',
);

const who =
  '(?:i|we|he|she|they|the|user|customer|client|person|contact|lead|subscriber|العميل|الشخص)';
const startsWithNot = new RegExp(
  String.raw`^(?:${who} )*(?:(?:no|none|nope|nothing)${stop}|non$|${not}${stop}|(?:لا|لم|لن|غير|عدم|مش|مو|ليس|لست|ابدا|كلا)${stop})`,
  'u',
);
const agreeing =
  'agree|consent|accept|opt(?:ed)? ?in|permi|allow|subscri|approv|given|grant|valid|active|longer|any ?more|want|interest|confirm|tick|check|sign';
const notAgreeing = new RegExp(
  [
    String.raw`(?:^| )(?:no|${not})(?: [a-z]+){0,2} (?:${agreeing})`,
    `(?:^| )${not}(?: [a-z]+)? (?:obtain|provid|receiv)`,
    `(?:^| )non (?:${agreeing})`,
    '(?:^| )(?:wants?|wishes|accepts?|gave|gives?) no ',
    '(?:^| )without (?:their |his |her |any )?(?:consent|permission|agreement)',
    String.raw`(?:^| )(?:لا|لم|لن|غير|عدم|بدون|ما|مش|مو|ليس|لست)(?: \p{L}+)? \p{L}*وافق`,
  ].join('|'),
  'u',
);
const saidNo = new RegExp(
  [
    `(?:^| )no${clauseStop}`,
    '(?:^| )(?:said|says|say|answered|replied) no (?!problem|worr|issue|doubt)',
    `(?:^|, )(?:n(?! , a(?: |$))|false|لا)${clauseStop}`,
  ].join('|'),
  'u',
);
const askedToLeave = new RegExp(
  [
    String.raw`(?:^| )(?:ask|request|want|tell|told|demand|please)\p{L}*(?: (?:us|we|me|you|to|be|for|get))* (?:remov|delet|stop(?! (?:by|at)${stop}))`,
    `(?:^|, )(?:(?:remove|delete) (?:me|them)|take (?:me|them) off|against)${stop}`,
    '(?:^|, )stop (?:e ?mail|contact|send|call|writ|messag|ads)',
    'طلب\\p{L}* (?:ال)?(?:حذف|ازالة)',
  ].join('|'),
  'u',
);
const ended = new RegExp(
  String.raw`(?:^|, )(?:(?:${who}|${helper}) )*(?:(?:expired|cancell?ed|terminated|deactivated|disabled|inactive|invalid|suspended|lapsed|removed|blocked|deleted|voided|unconfirmed)${stop}|(?:unchecked|unticked|off|out|pending|stop(?:ped)?|ended|cancel|void)(?= ,|$)|ملغ|منته)`,
  'u',
);
const refusal = new RegExp(refusing, 'u');
const didRefuse = new RegExp(
  [
    'withdr(?:ew|awn)|(?:revok|declin|refus|reject|unsubscrib|object|oppos|disagre|deni)ed',
    '(?:revok|declin|refus|disagre|deni)es|rejects|opt(?:ed|s) ?out',
    '(?:click|press|us|hit|tapp?)(?:ed|s)? (?:on )?(?:the |our )?(?:unsubscri|opt ?out|withdraw|declin|refus|reject)',
    `(?:^|, |banner )(?:${refuseWord}|unsubscribe|withdraw|object|refusal|rejection)(?: all| ads)*${clauseStop}`,
  ].join('|'),
);
const mayRefuse =
  /(?:^| )(?:can|may|could|links?|buttons?|banners?|rights?|options?|how|able|free|possib[a-z]*|revocable|easy|any ?time|or)(?= |$)|يمكن|امكان|رابط|زر|حق/u;

const unable = /(?:^| )(?:can|cannot|could|couldn|would|wouldn) /;
const still = new RegExp(
  [
    '^(?:still |is )*(?:active|agree[ds]?|consent(?:s|ed)?|given|granted|valid|in|opt(?:ed)? in|subscribed|in force)$',
    '^(?:unlimited|indefinite(?:ly)?|permanent(?:ly)?|forever|lifetime|ongoing|open ended|perpetual)$',
    String.raw`^\d+ ?(?:day|week|month|year)s?$`,
    String.raw`^(?:موافقة?|مشتركة?|سارية?|فعالة?|نشطة?|دايمة?|مفتوحة?)$`,
    '^(?:n|false|0|(?:no|never|none|nope|nothing|not)(?: yet)?)$',
    '^(?:not applicable|does not apply|no (?:end|limit|time limit|date))$',
    '^(?:لا|لا يوجد|لا ينطبق|ابدا|كلا|ليس بعد|غير محدودة?)$',
  ].join('|'),
  'u',
);
const notCounted =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|times?|days?|weeks?|months?|years?|people|ads?|e-?mails?)';
const numberSign = new RegExp(
  String.raw`(?:(?<=\S )|(?<=^\s*)(?=no\. ?\d{1,4} \p{L}))no\. ?(?=\d)(?!\d+(?:[/.-]\d| ${notCounted}(?!\p{L})))`,
  'giu',
);
const slashedChoice = new RegExp(
  String.raw`(?<=(?:${agreeWord}|${refuseWord})(?: all)?) ?/ ?(?=${agreeWord}|${refuseWord})`.replaceAll(
    /(?<=opt) /g,
    '[- ]?',
  ),
  'gi',
);

function foldAnswer(value: string) {
  const visible = value.replaceAll(/\p{Cf}/gu, '');
  return isBlank(visible) ? '' : foldText(visible);
}

function joinClauses(clauses: readonly string[]) {
  return clauses.filter((clause) => clause !== '').join(' , ');
}

function readClauses(value: string) {
  const clauses = value
    .replaceAll(/\p{Cf}/gu, '')
    .replaceAll(numberSign, 'number ')
    .replaceAll(/https?:\/\/\S+/gi, 'address')
    .replaceAll(slashedChoice, ' or ')
    .split(clauseEnd);
  return joinClauses(clauses.map(foldText));
}

function leaveOut(text: string, words: RegExp) {
  const clauses = text.replaceAll(words, ' ').split(',');
  return joinClauses(clauses.map((clause) => clause.replaceAll(/\s+/g, ' ').trim()));
}

function readStatement(value: string) {
  return leaveOut(readClauses(value), harmless);
}

function refusesInWords(text: string) {
  const hasRefused = refusal.test(text) && (didRefuse.test(text) || !mayRefuse.test(text));
  return hasRefused || [notAgreeing, saidNo, askedToLeave, ended].some((words) => words.test(text));
}

export function saysRefused(value: string) {
  const text = readStatement(value);
  const saysNo =
    crosses.test(value) || endsWithZero.test(value) || noWords.includes(foldAnswer(value));
  return saysNo || startsWithNot.test(text) || refusesInWords(text);
}

export function saysStillAgrees(value: string) {
  const text = readClauses(value).replace(/^yes , /, '');
  if (foldAnswer(value) === '' || unable.test(text)) {
    return onlyCrosses.test(value);
  }
  const rest = leaveOut(text, notEnding);
  return rest === '' || rest.split(' , ').every((clause) => still.test(clause));
}

export function saysOnlyYesOrNo(value: string) {
  const text = foldAnswer(value);
  return yesWords.includes(text) || noWords.includes(text);
}

export function readAgreementAnswer(value: string) {
  const text = foldAnswer(value);
  const isNoAnswer = text === '' || yesWords.includes(text) || saysRefused(value);
  return isNoAnswer || readStatement(value) === '' ? null : value.trim();
}
