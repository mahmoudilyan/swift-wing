import { foldText, isBlank } from './lead-values.ts';

const noWords: readonly string[] = ['no', 'n', 'false', '0', 'لا'];
const yesWords: readonly string[] = ['yes', 'y', 'true', '1', 'نعم'];
const refusals: readonly string[] = [
  ...['withdrawn', 'withdrew', 'revoked', 'declined', 'denied', 'refused', 'rejected', 'expired'],
  ...['cancelled', 'canceled', 'unsubscribed', 'not subscribed', 'disagreed', 'never', 'out'],
  ...['opt out', 'optout', 'opted out', 'not opted in', 'no consent', 'not given', 'not granted'],
  ...[
    'not agreed',
    'did not agree',
    'not consented',
    'مرفوض',
    'رفض',
    'ملغي',
    'ملغى',
    'غير موافق',
    'لم يوافق',
    'لا يوافق',
    'لا اوافق',
  ],
];

function foldAnswer(value: string) {
  const visible = value.replaceAll(/\p{Cf}/gu, '');
  return isBlank(visible) ? '' : foldText(visible);
}

export function saysNo(value: string) {
  return noWords.includes(foldAnswer(value));
}

export function saysRefused(value: string) {
  return saysNo(value) || refusals.includes(foldAnswer(value));
}

export function readAgreementAnswer(value: string) {
  const text = foldAnswer(value);
  return text === '' || yesWords.includes(text) || saysRefused(value) ? null : value.trim();
}
