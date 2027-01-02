import { readCell, saysNo } from './agreement-answer.ts';
import { hasStarted, isEmptyDate, readDateReadings } from './agreement-date.ts';
import { listWords, readHeaderKinds } from './agreement-words.ts';
import type { RefusalKind } from './agreement-words.ts';
import { foldText } from './lead-values.ts';

export type RefusalColumn = { index: number; kinds: readonly RefusalKind[] };
type Agreed = { day: string | null; now: Date };

const given = new Set(
  listWords(
    'yes y true 1 x ✓ ✔ ✅ ☑ ok agree agreed accept accepted consent consented opt_in opted_in optin double_opt_in single_opt_in subscribed granted given active confirmed allowed approved signed نعم موافق موافقة وافق وافقت اوافق مشترك مشتركة',
  ),
);
const notEnded = new Set(
  listWords(
    'no n false 0 never none not_yet not_applicable not_withdrawn not_revoked not_cancelled not_expired not_unsubscribed not_opted_out opted_in subscribed لا ابدا لا_يوجد لم_يسحب لم_ينسحب',
  ),
);
const withoutEnd = new Set(
  listWords(
    '0 never none no_expiry no_expiry_date no_expiration no_expiration_date no_end no_end_date no_limit not_applicable never_expires does_not_expire not_expired unlimited indefinite permanent forever غير_محدود غير_محدودة لا_ينتهي لا_تنتهي لا_يوجد ابدا',
  ),
);
const left = new Set(
  listWords(
    'unsubscribe unsubscribed opt_out opted_out optout optedout withdrew withdrawn revoked declined refused rejected objected suppressed blacklisted blocklisted dnc consent_withdrawn consent_revoked consent_refused consent_declined no_consent never_subscribed not_subscribed never_opted_in not_opted_in never_consented not_consented not_agreed did_not_agree no_ads no_marketing do_not_contact do_not_email do_not_mail do_not_call الغى_الاشتراك الغت_الاشتراك الغاء_الاشتراك تم_الغاء_الاشتراك ملغي_الاشتراك انسحب انسحبت سحب_الموافقة سحبت_الموافقة غير_مشترك غير_مشتركة غير_موافق غير_موافقة لا_يوافق لا_توافق لم_يوافق لم_توافق رفض رفضت رافض مرفوض عدم_التواصل عدم_الاتصال عدم_الازعاج',
  ),
);
const longestLeft = 40;

function keepsDate(kind: RefusalKind, value: string, { day, now }: Agreed) {
  const text = readCell(value);
  const days = Object.values(readDateReadings(value)).filter((reading) => reading !== undefined);
  if (kind === 'given') {
    return given.has(text) || days.length > 0;
  }
  const isFromBefore = (reading: string) => kind === 'ended' && day !== null && reading < day;
  return (
    (kind === 'ended' ? notEnded : withoutEnd).has(text) ||
    isEmptyDate(value) ||
    (days.length > 0 && days.every((reading) => !hasStarted(reading, now) || isFromBefore(reading)))
  );
}

function takesDate(kinds: readonly RefusalKind[], value: string, agreed: Agreed) {
  return readCell(value) !== '' && !kinds.every((kind) => keepsDate(kind, value, agreed));
}

function saysLeft(value: string) {
  return value.length <= longestLeft && left.has(foldText(readCell(value)));
}

export function readRefusalKinds(header: string, values: readonly string[]) {
  const kinds = readHeaderKinds(header);
  return kinds.length === 0 && values.some(saysLeft) ? (['given'] as const) : kinds;
}

export function countRefusals(header: string, values: readonly string[], now: Date) {
  const kinds = readRefusalKinds(header, values);
  return kinds.length === 0
    ? null
    : values.filter((value) => takesDate(kinds, value, { day: null, now })).length;
}

export function createRefusalReader(
  columns: readonly RefusalColumn[],
  { answerAt, now }: { answerAt: number | null; now: Date },
) {
  return (values: readonly string[], day: string | null) =>
    (answerAt !== null && saysNo(values[answerAt] ?? '')) ||
    columns.some(({ index, kinds }) => takesDate(kinds, values[index] ?? '', { day, now }));
}
