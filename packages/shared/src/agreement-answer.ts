import { listWords, matchWords, notWords, refusingWords } from './agreement-words.ts';
import { foldText, isBlank } from './lead-values.ts';

const yesWords = listWords('yes y true 1 نعم');
const onlyNoWords = listWords('no n false 0 لا');
const noes = matchWords(
  notWords,
  refusingWords,
  'n nope none nothing nobody neither nor false off against wasnt havent cant wont wouldnt couldnt expir* unchecked unticked invalid ولا ولم ليس* لست مش مو ما كلا ابدا *انته* *منته*',
);
const crosses = /[✗✘✖✕×☒☐⬜❌⛔🚫👎]/u;
const zero = /(?:^|\s|[^\p{N}][:=])[0٠]+(?![\p{N}.:/-])/u;

export function readCell(value: string) {
  const text = value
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

export function saysOnlyYesOrNo(value: string) {
  const text = foldText(readCell(value));
  return yesWords.includes(text) || onlyNoWords.includes(text);
}

export function readAgreementAnswer(value: string) {
  const text = foldText(readCell(value));
  return text === '' || yesWords.includes(text) || saysNo(value) ? null : value.trim();
}
