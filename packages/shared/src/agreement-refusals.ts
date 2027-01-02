import { saysNo, saysRefused } from './agreement-answer.ts';
import { hasStarted, readDateReadings } from './agreement-date.ts';
import { namesAdsPlace, namesOnlyOtherChannel, readRefusalKind } from './agreement-words.ts';
import { foldText, isBlank } from './lead-values.ts';

type RefusalKind = 'given' | 'ended';
type RefusalColumn = { index: number; kind: RefusalKind };
type Places = { dateAt: number | null; answerAt: number | null };
type Agreed = { day: string | null; now: Date };

const stillAgrees: readonly string[] = [
  ...['active', 'agreed', 'consented', 'given', 'granted', 'valid'],
  ...['in', 'opt in', 'opted in', 'subscribed'],
];

function hasEnded(value: string, { day, now }: Agreed) {
  if (isBlank(value) || saysNo(value) || stillAgrees.includes(foldText(value))) {
    return false;
  }
  const { dayFirst, monthFirst } = readDateReadings(value);
  const readings = [dayFirst, monthFirst].filter((reading) => reading !== undefined);
  return (
    readings.length === 0 ||
    readings.some((reading) => hasStarted(reading, now) && (day === null || reading >= day))
  );
}

function refuses(kind: RefusalKind, value: string, agreed: Agreed) {
  return kind === 'given' ? saysRefused(value) : hasEnded(value, agreed);
}

export function holdsRefusals(header: string, values: readonly string[], now: Date) {
  const kind = readRefusalKind(header) ?? 'given';
  return values.some((value) => refuses(kind, value, { day: null, now }));
}

export function findRefusalColumns(
  headers: readonly string[],
  { dateAt, answerAt }: Places,
): RefusalColumn[] {
  const isDateForAds = dateAt !== null && namesAdsPlace(headers[dateAt] ?? '');
  return headers.flatMap((header, index): RefusalColumn[] => {
    if (index === dateAt) {
      return [];
    }
    if (index === answerAt) {
      return [{ index, kind: 'given' }];
    }
    const kind = readRefusalKind(header);
    const isOtherMatter = isDateForAds && namesOnlyOtherChannel(header);
    return kind === undefined || isOtherMatter ? [] : [{ index, kind }];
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
