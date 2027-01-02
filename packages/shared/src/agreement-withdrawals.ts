import { isOnlyCross, onlyNoWords, readCell, yesWords } from './agreement-answer.ts';
import { findLatestDay, hasStarted, readDateReadings } from './agreement-date.ts';
import type { AgreementDateOrder } from './agreement-date.ts';
import { saysOnlyLeft, ticks } from './agreement-refusals.ts';
import type { RefusalColumn } from './agreement-refusals.ts';
import { listWords } from './agreement-words.ts';
import type { RefusalKind } from './agreement-words.ts';
import { foldText } from './lead-values.ts';

export type Withdrawal = { on: string | null };
type Agreed = { day: string | null; now: Date; order: AgreementDateOrder | null };
type Place = Pick<RefusalColumn, 'isNamed' | 'kinds'>;
type ClearNo = { kind: RefusalKind; on: string | null };

const tickSigns = new Set(listWords(ticks));

function readDays(value: string, order: AgreementDateOrder | null) {
  const { dayFirst, monthFirst } = readDateReadings(value);
  const chosen = order === 'month_first' ? monthFirst : dayFirst;
  const days = [dayFirst, monthFirst].filter((day) => day !== undefined).toSorted();
  return order === null || chosen === undefined ? days : [chosen];
}

function readEnd(kind: RefusalKind, value: string, { day, now, order }: Agreed) {
  const days = readDays(value, order);
  const hasCome = (reading: string) =>
    kind === 'ended' ? hasStarted(reading, now) : reading < now.toISOString().slice(0, 10);
  const isOver = days.every((reading) => hasCome(reading) && reading >= (day ?? ''));
  return isOver ? days.at(-1) : undefined;
}

function isPlain(kind: RefusalKind, value: string) {
  const cell = readCell(value);
  const text = foldText(cell);
  switch (kind) {
    case 'given':
      return onlyNoWords.includes(text) || isOnlyCross(value);
    case 'ended':
      return yesWords.includes(text) || tickSigns.has(cell);
    case 'expires':
      return false;
  }
}

function readClearNo(
  { isNamed, kind }: Pick<Place, 'isNamed'> & { kind: RefusalKind },
  value: string,
  agreed: Agreed,
): ClearNo | undefined {
  const end = kind === 'given' ? undefined : readEnd(kind, value, agreed);
  const isNo = (isNamed && isPlain(kind, value)) || saysOnlyLeft(value, { isNamed });
  return end !== undefined || isNo ? { kind, on: end ?? null } : undefined;
}

function readCellNo({ isNamed, kinds }: Place, value: string, agreed: Agreed) {
  const noes = kinds.flatMap((kind) => readClearNo({ isNamed, kind }, value, agreed) ?? []);
  return noes.length === kinds.length ? noes : [];
}

export function createWithdrawalReader(
  columns: readonly RefusalColumn[],
  {
    answerAt,
    dateAt,
    now,
    order,
  }: Omit<Agreed, 'day'> & { answerAt: number | null; dateAt: number | null },
) {
  const given = { kinds: ['given'] as const, isNamed: true };
  const answers = answerAt === null ? [] : [{ index: answerAt, ...given }];
  const read: readonly RefusalColumn[] = [...columns, ...answers];
  return (values: readonly string[], day: string | null): Withdrawal | undefined => {
    const agreed = { day, now, order };
    const date = dateAt === null ? '' : (values[dateAt] ?? '');
    const noes = [
      ...read.flatMap(({ index, order: own, ...place }) =>
        readCellNo(place, values[index] ?? '', { ...agreed, order: own ?? order }),
      ),
      ...(/\p{L}/u.test(date) ? readCellNo(given, date, agreed) : []),
    ];
    if (noes.length === 0) {
      return undefined;
    }
    const ends = noes.flatMap(({ kind, on }) => (kind === 'ended' ? [on] : []));
    const hasOnlyExpired = noes.every(({ kind, on }) => kind === 'expires' && on !== null);
    const latest = findLatestDay([day, ...ends]);
    return { on: latest ?? (hasOnlyExpired ? findLatestDay(noes.map(({ on }) => on)) : null) };
  };
}
