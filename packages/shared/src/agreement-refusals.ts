import { readCell, saysNo } from './agreement-answer.ts';
import { hasStarted, isEmptyDate, readDateReadings } from './agreement-date.ts';
import type { AgreementDateOrder } from './agreement-date.ts';
import {
  dropHelpers,
  isOnlyRefusal,
  listWords,
  mentionsAgreement,
  readHeaderKinds,
} from './agreement-words.ts';
import type { RefusalKind } from './agreement-words.ts';
import { foldText } from './lead-values.ts';

export type RefusalColumn = {
  index: number;
  kinds: readonly RefusalKind[];
  isNamed: boolean;
  order?: AgreementDateOrder | null;
};
type Agreed = { day: string | null; now: Date };

export const ticks = 'x ✓ ✔ ✅ ☑';
const given = new Set(
  listWords(
    `yes y true 1 ${ticks} ok agree agreed accept accepted consent consented opt_in opted_in optin double_opt_in single_opt_in subscribed granted given active confirmed allowed approved signed نعم موافق موافقة وافق وافقت اوافق مشترك مشتركة`,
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
const turnedDown = new Set(
  listWords(
    'declined denied refused rejected objected excluded رفض الرفض رفضت رافض رافضة مرفوض مرفوضة مستبعد مستبعدة ملغي ملغى ملغية ملغاة',
  ),
);
const left = new Set(
  listWords(
    'suppressed blacklisted blocklisted dnc no_ads no_marketing do_not_contact do_not_email do_not_mail do_not_call do_not_send_ads لا_ترسل_اعلانات لا_ترسلوا_اعلانات عدم_التواصل عدم_الاتصال عدم_الازعاج',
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
  if (value.trim().length > longestLeft) {
    return false;
  }
  const text = foldText(readCell(value));
  const isListed = [left, turnedDown].some((words) => words.has(dropHelpers(text)));
  return isListed || (mentionsAgreement(text) && saysNo(value));
}

export function saysOnlyLeft(value: string, { isNamed }: Pick<RefusalColumn, 'isNamed'>) {
  const text = foldText(readCell(value));
  const word = dropHelpers(text);
  return turnedDown.has(word)
    ? isNamed
    : saysLeft(value) && (left.has(word) || isOnlyRefusal(text));
}

export function speaksOfConsent(header: string) {
  return readHeaderKinds(header).length > 0;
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
  columns: readonly Pick<RefusalColumn, 'index' | 'kinds'>[],
  { answerAt, now }: { answerAt: number | null; now: Date },
) {
  return (values: readonly string[], day: string | null) =>
    (answerAt !== null && saysNo(values[answerAt] ?? '')) ||
    columns.some(({ index, kinds }) => takesDate(kinds, values[index] ?? '', { day, now }));
}
