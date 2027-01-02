import { refusingStems } from './agreement-words.ts';
import { foldText, isBlank } from './lead-values.ts';

const noWords: readonly string[] = ['no', 'n', 'false', '0', 'لا'];
const yesWords: readonly string[] = ['yes', 'y', 'true', '1', 'نعم'];
const crosses = /[✗✘✖❌🚫☐]/u;
const clauseEnd = /[.,;:()[\]|/\n،؛–—]| - /u;

const stop = '(?= |$)';
const helper = '(?:do|does|did|has|have|had|is|are|was|were|will|would|could|can|been)';
const not = String.raw`(?:${helper} )?(?:not|never|cannot|(?:do|does|did|has|have|had|is|are|was|were|wo|would|could|ca)n ?t)`;
const refusing = String.raw`${refusingStems}|reject|object(?!iv)|den(?:y|ie)|opt(?:ed|s)? ?out|انسحب|الغ[يى]|(?:^| )سحبت?(?= ,|$)|سحب\p{L}* (?:ال)?موافق|عترض`;
const ending = 'expir|cancel|terminat|deactivat|suspend';
const condition = 'condition|purchase|obligation|pressure|strings|pre ?(?:ticked|checked|selected)';
const noun =
  'objections?|withdrawals?|refusals?|revocations?|cancellations?|expir(?:y|ation)|end(?= dates?)';

const harmless = new RegExp(
  [
    String.raw`(?:^| )${not}(?: (?:yet|be|been|ever|a|an|any))*(?: (?:${refusing}|${ending}|${condition})\p{L}*)+`,
    String.raw`(?:^| )(?:no|without)(?: any)? (?:${noun}|(?:${condition})\p{L}*)(?: dates?)?${stop}`,
    String.raw`(?:^| )(?:لم|لا|غير|بدون)(?: يتم| يكن| اي)? \p{L}*(?:رفض|سحب|ملغ|يلغ|الغا|اعتراض|عترض|مانع|نته|شرط|شروط|مشروط)\p{L}*(?: الموافقة)?`,
    String.raw`(?:^| )(?:be|until|unless|if) (?:\p{L}+ )?(?:withdrawn|revoked|refused|cancelled|canceled)${stop}`,
    String.raw`(?:^| )(?:if|unless) [^,]*`,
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
    '(?:^| )(?:wants?|wishes|accepts?|gave|gives?) no ',
    '(?:^| )without (?:their |his |her |any )?(?:consent|permission|agreement)',
    String.raw`(?:^| )(?:لا|لم|لن|غير|عدم|بدون|ما|مش|مو|ليس|لست)(?: \p{L}+)? \p{L}*وافق`,
  ].join('|'),
  'u',
);
const saidNo = new RegExp(
  String.raw`(?:^|, |said |says )no(?= ,|$)|(?:^| )no$|^no longer${stop}`,
  'u',
);
const ended = new RegExp(
  String.raw`(?:^|, )(?:(?:${who}|${helper}) )*(?:(?:expired|cancell?ed|terminated|deactivated|disabled|inactive|invalid|suspended|lapsed|removed|blocked|deleted|voided|unconfirmed)${stop}|(?:unchecked|unticked|off|out|pending|stop(?:ped)?|ended|cancel|void)(?= ,|$)|ملغ|منته)`,
  'u',
);
const refusal = new RegExp(refusing, 'u');
const didRefuse =
  /withdr(?:ew|awn)|(?:revok|declin|refus|reject|unsubscrib|object|disagre|deni)ed|opt(?:ed|s) ?out|(?:click|press|us|hit|tapp?)(?:ed|s)? (?:on )?(?:the |our )?(?:unsubscri|opt ?out|withdraw|declin|refus|reject)/;
const mayRefuse =
  /(?:^| )(?:can|may|could|link|button|right|option|how|able|free|possib[a-z]*|revocable|easy|any ?time|or)(?= |$)|يمكن|امكان|رابط|زر|حق/u;

const still = new RegExp(
  [
    '^(?:yes , )?(?:still |is )*(?:active|agree[ds]?|consent(?:s|ed)?|given|granted|valid|in|opt(?:ed)? in|subscribed)$',
    '^still ',
    '^(?:unlimited|indefinite(?:ly)?|permanent(?:ly)?|forever|lifetime|ongoing|open ended|perpetual)$',
    String.raw`^\d+ ?(?:day|week|month|year)s?$`,
    String.raw`^(?:موافقة?|مشتركة?|سارية?|فعالة?|نشطة?|دايمة?|مفتوحة?)$`,
  ].join('|'),
  'u',
);

function foldAnswer(value: string) {
  const visible = value.replaceAll(/\p{Cf}/gu, '');
  return isBlank(visible) ? '' : foldText(visible);
}

function readStatement(value: string) {
  const text = value
    .replaceAll(/\p{Cf}/gu, '')
    .replaceAll(/(?<=\S )no\. ?(?=\d)/gi, 'number ')
    .replaceAll(/https?:\/\/\S+/gi, 'address')
    .split(clauseEnd)
    .map(foldText)
    .filter((clause) => clause !== '')
    .join(' , ');
  return text.replaceAll(harmless, ' ').replaceAll(/\s+/g, ' ').trim();
}

function saysNo(value: string) {
  return crosses.test(value) || noWords.includes(foldAnswer(value));
}

function refusesInWords(text: string) {
  const hasRefused = refusal.test(text) && (didRefuse.test(text) || !mayRefuse.test(text));
  return hasRefused || [notAgreeing, saidNo, ended].some((words) => words.test(text));
}

export function saysRefused(value: string) {
  const text = readStatement(value);
  return saysNo(value) || startsWithNot.test(text) || refusesInWords(text);
}

export function saysStillAgrees(value: string) {
  const text = readStatement(value);
  if (saysNo(value) || (text === '' && foldAnswer(value) !== '')) {
    return true;
  }
  return (still.test(text) || startsWithNot.test(text)) && !refusesInWords(text);
}

export function readAgreementAnswer(value: string) {
  const text = foldAnswer(value);
  const isNoAnswer = text === '' || yesWords.includes(text) || saysRefused(value);
  return isNoAnswer || readStatement(value) === '' ? null : value.trim();
}
