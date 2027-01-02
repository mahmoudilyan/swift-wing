import { readCell, saysNo } from './agreement-answer.ts';
import { hasStarted, isEmptyDate, readDateReadings } from './agreement-date.ts';
import { listWords, readRefusalKinds } from './agreement-words.ts';
import type { RefusalKind } from './agreement-words.ts';

type Places = { dateAt: number | null; answerAt: number | null };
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

export function countRefusals(header: string, values: readonly string[], now: Date) {
  const kinds = readRefusalKinds(header);
  return values.filter((value) => takesDate(kinds, value, { day: null, now })).length;
}

export function findRefusalColumns(headers: readonly string[], { dateAt, answerAt }: Places) {
  return headers.flatMap((header, index) =>
    index === dateAt || index === answerAt || readRefusalKinds(header).length === 0 ? [] : [index],
  );
}

export function createRefusalReader(
  headers: readonly string[],
  { ignored, now, ...places }: Places & { ignored: readonly number[]; now: Date },
) {
  const { answerAt } = places;
  const columns = findRefusalColumns(headers, places)
    .filter((index) => !ignored.includes(index))
    .map((index) => ({ index, kinds: readRefusalKinds(headers[index] ?? '') }));
  return (values: readonly string[], day: string | null) =>
    (answerAt !== null && saysNo(values[answerAt] ?? '')) ||
    columns.some(({ index, kinds }) => takesDate(kinds, values[index] ?? '', { day, now }));
}
