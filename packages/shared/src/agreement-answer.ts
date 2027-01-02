import { foldDigits } from './agreement-date.ts';
import { endingWords, listWords, matchWords, notWords } from './agreement-words.ts';
import { foldText, isBlank } from './lead-values.ts';

export const yesWords: readonly string[] = listWords('yes y true 1 نعم');
export const onlyNoWords: readonly string[] = listWords('no n false 0 لا');
const noes = matchWords(
  notWords,
  endingWords,
  'n nope none nothing nobody neither nor nah nay false against wasnt havent cant wont wouldnt couldnt expir* unchecked unticked مش مو ما كلا ابدا *انته*',
);
const crosses = /[✗✘✖✕×☒☐⬜❌⛔🚫👎]/u;
const filledBox = '☒';
const zero = /(?:^|\s|[^\p{N}][:=])[0٠]+(?![\p{N}.:/-])/u;

export function readCell(value: string) {
  const text = foldDigits(value)
    .normalize('NFKD')
    .replaceAll(/[\p{Cf}\p{M}]/gu, '')
    .replaceAll(/(\p{L})[\s_-]+/gu, '$1 ')
    .trim()
    .toLowerCase();
  return text !== 'none' && isBlank(text) ? '' : text;
}

export function saysNo(value: string) {
  const text = readCell(value);
  const isMarked = crosses.test(text) || zero.test(text);
  return text !== '' && (isMarked || noes.test(foldText(text)));
}

export function isOnlyCross(value: string) {
  const isCross = crosses.test(value) && !value.includes(filledBox);
  return isCross && readCell(value).replace(crosses, '').trim() === '';
}

export function findNo(value: string) {
  const sign = crosses.exec(value) ?? /[0٠]+$/.exec(zero.exec(value)?.[0] ?? '');
  const words = value.match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? [];
  const word = words.find((one) => noes.test(foldText(one)));
  return word ?? noes.exec(foldText(value))?.[0].trim() ?? sign?.[0];
}

export function saysOnlyYesOrNo(value: string) {
  const text = foldText(readCell(value));
  return yesWords.includes(text) || onlyNoWords.includes(text);
}

export function readAgreementAnswer(value: string) {
  const text = foldText(readCell(value));
  return text === '' || yesWords.includes(text) || saysNo(value) ? null : value.trim();
}
