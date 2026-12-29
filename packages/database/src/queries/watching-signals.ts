import type { SignalKind, SignalSettings } from '@swift-wing/shared';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { trackedSignals } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { lockSignalsInOrder } from './signal-hits.ts';
import type { RecordedHit } from './signal-hits.ts';
import { selectWatchedCompanies } from './watched-companies.ts';

export type LockedSignal = Awaited<ReturnType<typeof lockSignalsInOrder>>[number];

export async function listWatchingSignals(
  database: Pick<Database, 'execute' | 'select'>,
  { domain, kind }: { domain: string; kind: SignalKind },
): Promise<{ id: string; settings: SignalSettings }[]> {
  const isWatching = and(eq(trackedSignals.kind, kind), isNotNull(trackedSignals.enabledSince));
  const { rows } = await database.execute<{ signal_id: string }>(
    sql`select signal_id from ${selectWatchedCompanies(isWatching)} as watched
      where domain = ${domain}`,
  );
  return database
    .select({ id: trackedSignals.id, settings: trackedSignals.settings })
    .from(trackedSignals)
    .where(
      isOneOf(
        trackedSignals.id,
        rows.map(({ signal_id }) => signal_id),
      ),
    );
}

export async function recordForSignals(
  transaction: Transaction,
  request: { signalIds: readonly string[]; at: Date },
  record: (savepoint: Transaction, signal: LockedSignal) => Promise<RecordedHit | undefined>,
): Promise<{ started: number; errors: unknown[] }> {
  const errors: unknown[] = [];
  let started = 0;
  for (const signal of await lockSignalsInOrder(transaction, request)) {
    try {
      const hit = await transaction.transaction((savepoint) => record(savepoint, signal));
      started += hit?.status === 'recorded' && hit.eventId !== null ? 1 : 0;
    } catch (error) {
      errors.push(error);
    }
  }
  return { started, errors };
}
