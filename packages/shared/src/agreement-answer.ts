import { foldText, isBlank } from './lead-values.ts';

const wordsWithoutAWay: readonly string[] = [
  ...['', 'no', 'n', 'false', '0', 'لا'],
  ...['yes', 'y', 'true', '1', 'نعم'],
];

export function readAgreementAnswer(value: string) {
  const visible = value.replaceAll(/\p{Cf}/gu, '');
  return isBlank(visible) || wordsWithoutAWay.includes(foldText(visible)) ? null : value.trim();
}
