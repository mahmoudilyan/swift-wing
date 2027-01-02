import { saysRefused, saysStillAgrees } from './agreement-answer.ts';
import { hasStarted, isEmptyDate, readDateReadings } from './agreement-date.ts';
import {
  namesAdsPlace,
  namesOnlyOtherChannel,
  namesOnlyPhone,
  namesPhone,
  readRefusalKind,
} from './agreement-words.ts';
import type { RefusalKind } from './agreement-words.ts';
import { isBlank } from './lead-values.ts';

type RefusalColumn = { index: number; kind: RefusalKind };
type Places = { dateAt: number | null; answerAt: number | null };
type Agreed = { day: string | null; now: Date };

function wasInEarlierYear(value: string, { day, now }: Agreed) {
  const year = /(?<!\d)20\d{2}(?!\d)/.exec(value)?.[0];
  return (
    year !== undefined &&
    Number(year) < now.getUTCFullYear() &&
    (day === null || year >= day.slice(0, 4))
  );
}

function hasEnded(kind: RefusalKind, value: string, agreed: Agreed) {
  if (isBlank(value) || isEmptyDate(value) || saysStillAgrees(value)) {
    return false;
  }
  const { day, now } = agreed;
  const { dayFirst, monthFirst } = readDateReadings(value);
  const readings = [dayFirst, monthFirst].filter((reading) => reading !== undefined);
  if (readings.length === 0) {
    return kind === 'ended' || saysRefused(value) || wasInEarlierYear(value, agreed);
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
    (namesAdsPlace(date) && namesOnlyOtherChannel(header)) ||
    (namesOnlyPhone(header) && !namesPhone(date));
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
