import { hasStarted, readDateReadings } from '@swift-wing/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheetRows } from '../schema/index.ts';
import type { ListColumn } from './list-columns.ts';
import { readClearDay } from './read-lead-values.ts';

type Typed = { value: string | null; deletedOn: string | null; isDateDeleted: boolean };

function readLastDay(text: string) {
  const now = new Date();
  return (
    Object.values(readDateReadings(text))
      .filter((day) => day !== undefined && hasStarted(day, now))
      .toSorted()
      .at(-1) ?? null
  );
}

export function readTypedDate(stored: string, typed: string | null): Typed | undefined {
  const value = typed === null || typed.trim() === '' ? null : readClearDay(typed);
  if (value === null && typed !== null && typed.trim() !== '') {
    return undefined;
  }
  const before = readLastDay(stored);
  const isGone = before !== null && (value === null || value < before);
  return {
    value,
    deletedOn: isGone ? before : null,
    isDateDeleted: value === null && stored.trim() !== '',
  };
}

export function markDeleted(day: string) {
  return { deletedAgreementOn: sql`greatest(${sheetRows.deletedAgreementOn}, ${day}::date)` };
}

export async function markDeletedColumn(
  transaction: Transaction,
  sheetId: string,
  { key }: Pick<ListColumn, 'key'>,
): Promise<number> {
  const stored = sql<string>`${sheetRows.values} ->> ${String(key)}::text`;
  const isInList = eq(sheetRows.sheetId, sheetId);
  const rows = await transaction
    .select({ text: stored, deletedAt: sheetRows.deletedAt })
    .from(sheetRows)
    .where(and(isInList, sql`${stored} ~ '\\S'`))
    .orderBy(asc(sheetRows.id))
    .for('no key update');
  const days = [...new Set(rows.map(({ text }) => text))].flatMap((text) => {
    const day = readLastDay(text);
    return day === null ? [] : [{ text, day }];
  });
  if (days.length > 0) {
    const texts = sql.param(days.map(({ text }) => text));
    await transaction
      .update(sheetRows)
      .set({ deletedAgreementOn: sql`greatest(${sheetRows.deletedAgreementOn}, dated.day)` })
      .from(
        sql`unnest(${texts}::text[], ${sql.param(days.map(({ day }) => day))}::date[]) as dated(text, day)`,
      )
      .where(and(isInList, sql`${stored} = dated.text`));
  }
  return rows.filter(({ deletedAt }) => deletedAt === null).length;
}
