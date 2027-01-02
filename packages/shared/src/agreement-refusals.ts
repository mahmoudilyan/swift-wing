import { saysRefused, saysStillAgrees } from './agreement-answer.ts';
import {
  hasStarted,
  isEmptyDate,
  mayHoldPastDay,
  readDateReadings,
  readLastDays,
} from './agreement-date.ts';
import {
  isOnlyForOtherChannel,
  isOnlyForPhone,
  namesAdsPlace,
  namesPhone,
  readRefusalKind,
} from './agreement-words.ts';
import type { RefusalKind } from './agreement-words.ts';
import { isBlank } from './lead-values.ts';

type RefusalColumn = { index: number; kind: RefusalKind };
type Places = { dateAt: number | null; answerAt: number | null };
type Agreed = { day: string | null; now: Date };

function hasEnded(kind: RefusalKind, value: string, { day, now }: Agreed) {
  if (isBlank(value) || isEmptyDate(value) || saysStillAgrees(value)) {
    return false;
  }
  const isExpiry = kind === 'expires';
  const days = isExpiry ? readLastDays(value) : Object.values(readDateReadings(value));
  const readings = days.filter((reading) => reading !== undefined);
  if (readings.length === 0) {
    return !isExpiry || saysRefused(value) || mayHoldPastDay(value, now);
  }
  return readings.some((reading) => hasStarted(reading, now) && (day === null || reading >= day));
}

function refuses(kind: RefusalKind, value: string, agreed: Agreed) {
  return kind === 'given' ? saysRefused(value) : hasEnded(kind, value, agreed);
}

export function holdsRefusals(header: string, values: readonly string[], now: Date) {
  const kind = readRefusalKind(header) ?? 'given';
  return values.some((value) => refuses(kind, value, { day: null, now }));
}

export function findRefusalColumns(
  headers: readonly string[],
  { dateAt, answerAt }: Places,
): RefusalColumn[] {
  const date = dateAt === null ? '' : (headers[dateAt] ?? '');
  const isOtherMatter = (header: string) =>
    (namesAdsPlace(date) && isOnlyForOtherChannel(header)) ||
    (isOnlyForPhone(header) && !namesPhone(date));
  return headers.flatMap((header, index): RefusalColumn[] => {
    if (index === dateAt) {
      return [];
    }
    if (index === answerAt) {
      return [{ index, kind: 'given' }];
    }
    const kind = readRefusalKind(header);
    return kind === undefined || isOtherMatter(header) ? [] : [{ index, kind }];
  });
}

export function createRefusalReader(
  headers: readonly string[],
  { now, ...places }: Places & { now: Date },
) {
  const columns = findRefusalColumns(headers, places);
  return (values: readonly string[], day: string | null) =>
    columns.some(({ index, kind }) => refuses(kind, values[index] ?? '', { day, now }));
}
