import { foldDigits } from './agreement-date.ts';
import {
  createWordFinder,
  endingWords,
  listWords,
  matchWords,
  notWords,
} from './agreement-words.ts';
import { blankMarkers, foldText } from './lead-values.ts';
import { findTextParts } from './plain-letters.ts';

export const yesWords: readonly string[] = listWords('yes y true 1 نعم');
export const onlyNoWords: readonly string[] = listWords('no n false 0 لا');
const noNames = [
  notWords,
  endingWords,
  'n nope none nothing nobody neither nor nah nay false against wasnt havent cant wont wouldnt couldnt expir* unchecked unticked مش مو ما كلا ابدا *انته*',
];
const noes = matchWords(...noNames);
const hasNo = createWordFinder(...noNames);
const crosses = /[✗✘✖✕×☒☐⬜❌⛔🚫👎]/u;
const unevenGap = /[_-]|\s{2}|[^\S ]/;
const filledBox = '☒';
const zero = /(?:^|\s|[^\p{N}][:=])([0٠]+)(?![\p{N}.:/-])/u;

export function readCell(value: string) {
  const normalized = foldDigits(value).normalize('NFKD');
  const { afterLetter, hidden } = findTextParts(normalized);
  const plain = normalized.replaceAll(hidden, '');
  const text = (unevenGap.test(plain) ? plain.replaceAll(afterLetter, '$1 ') : plain)
    .trim()
    .toLowerCase();
  return text !== 'none' && blankMarkers.includes(text) ? '' : text;
}

function isNo(text: string, folded: string) {
  const isMarked = crosses.test(text) || (text.includes('0') && zero.test(text));
  return text !== '' && (isMarked || hasNo(folded));
}

export function saysNo(value: string) {
  const text = readCell(value);
  return isNo(text, foldText(text));
}

export function isOnlyCross(value: string) {
  const isCross = crosses.test(value) && !value.includes(filledBox);
  return isCross && readCell(value).replace(crosses, '').trim() === '';
}

export function findNo(value: string) {
  const sign = crosses.exec(value)?.[0] ?? zero.exec(value)?.[1];
  const words = value.match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? [];
  const word = words.find((one) => noes.test(foldText(one)));
  return word ?? noes.exec(foldText(value))?.[0].trim() ?? sign;
}

export function saysOnlyYesOrNo(value: string) {
  const text = foldText(readCell(value));
  return yesWords.includes(text) || onlyNoWords.includes(text);
}

export function readAgreementAnswer(value: string) {
  const text = readCell(value);
  const folded = foldText(text);
  const isAnswer = folded !== '' && !yesWords.includes(folded) && !isNo(text, folded);
  return isAnswer ? value.trim() : null;
}
