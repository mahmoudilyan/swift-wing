import { and, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { signalSourceCalls, signalSourceDays } from '../schema/index.ts';

export type SourceCall = { source: string; micros: number; limitMicros: number; at: Date };
export type ReservedCall =
  | { status: 'reserved'; callId: string }
  | { status: 'limit_reached'; spentMicros: number; isFirst: boolean };

function readDay(at: Date) {
  return at.toISOString().slice(0, 10);
}

async function lockDay(transaction: Transaction, day: string) {
  const [found] = await transaction
    .select()
    .from(signalSourceDays)
    .where(eq(signalSourceDays.day, day))
    .for('no key update');
  if (found === undefined) {
    throw new Error('The day of a source call is missing');
  }
  return found;
}

async function addSpending(transaction: Transaction, day: string, micros: number) {
  await transaction
    .update(signalSourceDays)
    .set({ spentMicros: sql`${signalSourceDays.spentMicros} + ${micros}` })
    .where(eq(signalSourceDays.day, day));
}

export function reserveSourceCall(
  database: Database,
  { at, limitMicros, micros, source }: SourceCall,
): Promise<ReservedCall> {
  const day = readDay(at);
  return database.transaction(async (transaction): Promise<ReservedCall> => {
    await transaction.insert(signalSourceDays).values({ day }).onConflictDoNothing();
    const { spentMicros, stoppedAt } = await lockDay(transaction, day);
    if (spentMicros + micros > limitMicros) {
      await transaction
        .update(signalSourceDays)
        .set({ stoppedAt: stoppedAt ?? at })
        .where(eq(signalSourceDays.day, day));
      return { status: 'limit_reached', spentMicros, isFirst: stoppedAt === null };
    }
    await addSpending(transaction, day, micros);
    const [call] = await transaction
      .insert(signalSourceCalls)
      .values({ day, source, reservedMicros: micros, createdAt: at })
      .returning({ id: signalSourceCalls.id });
    if (call === undefined) {
      throw new Error('The source call was not reserved');
    }
    return { status: 'reserved', callId: call.id };
  });
}

export function settleSourceCall(
  database: Database,
  { callId, costMicros, at }: { callId: string; costMicros: number | null; at: Date },
): Promise<void> {
  return database.transaction(async (transaction) => {
    const [call] = await transaction
      .select({ day: signalSourceCalls.day, reservedMicros: signalSourceCalls.reservedMicros })
      .from(signalSourceCalls)
      .where(eq(signalSourceCalls.id, callId));
    if (call === undefined) {
      return;
    }
    await lockDay(transaction, call.day);
    const { rowCount } = await transaction
      .update(signalSourceCalls)
      .set({ costMicros, settledAt: at })
      .where(and(eq(signalSourceCalls.id, callId), isNull(signalSourceCalls.settledAt)));
    if (rowCount === 1 && costMicros !== null) {
      await addSpending(transaction, call.day, costMicros - call.reservedMicros);
    }
  });
}

export async function sumSourceCosts(
  database: Pick<Database, 'select'>,
  { from, to }: { from: Date; to: Date },
): Promise<number> {
  const [total] = await database
    .select({
      micros: sql`coalesce(sum(${signalSourceCalls.costMicros}), 0)`.mapWith(Number),
    })
    .from(signalSourceCalls)
    .where(and(gte(signalSourceCalls.createdAt, from), lt(signalSourceCalls.createdAt, to)));
  return total?.micros ?? 0;
}

export async function purgeSourceCalls(
  database: Pick<Database, 'delete'>,
  { before }: { before: Date },
): Promise<void> {
  await database.delete(signalSourceDays).where(lt(signalSourceDays.day, readDay(before)));
}
