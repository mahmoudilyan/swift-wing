import { matchesChange } from '@swift-wing/shared';
import { and, asc, eq, gt, isNotNull, isNull, notExists, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { siteChecks, technologyChanges, technologyFacts, trackedSignals } from '../schema/index.ts';
import { lockSignalsInOrder, recordHit } from './signal-hits.ts';

type Change = typeof technologyChanges.$inferSelect;
type Signal = Awaited<ReturnType<typeof lockSignalsInOrder>>[number];

export type DeliveredChange =
  | { status: 'none' }
  | { status: 'delivered'; changeId: string; started: number; errors: unknown[] }
  | { status: 'refused'; changeId: string; technology: string; lost: number; checked: number };

const mostLostShare = 0.3;
const fewestLost = 3;
const giveUpAfterMs = 24 * 60 * 60 * 1000;

async function lockNextChange(
  transaction: Transaction,
  { at, exceptIds }: { at: Date; exceptIds: readonly string[] },
) {
  const isRoundOpen = transaction
    .select({ domain: siteChecks.domain })
    .from(siteChecks)
    .where(and(eq(siteChecks.round, technologyChanges.round), gt(siteChecks.claimedUntil, at)));
  const [change] = await transaction
    .select()
    .from(technologyChanges)
    .where(
      and(
        isNull(technologyChanges.deliveredAt),
        isNull(technologyChanges.refusedAt),
        exceptIds.length === 0 ? undefined : notInArray(technologyChanges.id, [...exceptIds]),
        notExists(isRoundOpen),
      ),
    )
    .orderBy(asc(technologyChanges.detectedAt), asc(technologyChanges.id))
    .limit(1)
    .for('no key update', { skipLocked: true });
  return change;
}

async function countLosses(transaction: Transaction, { round, technology }: Change) {
  const lost = await transaction.$count(
    technologyChanges,
    and(
      eq(technologyChanges.round, round),
      eq(technologyChanges.technology, technology),
      eq(technologyChanges.change, 'stopped'),
    ),
  );
  const [found] = await transaction
    .select({ total: sql`count(*)`.mapWith(Number) })
    .from(siteChecks)
    .innerJoin(technologyFacts, eq(technologyFacts.domain, siteChecks.domain))
    .where(
      and(
        eq(siteChecks.round, round),
        eq(siteChecks.state, 'live'),
        eq(technologyFacts.technology, technology),
        technologyFacts.isUsed,
      ),
    );
  return { lost, checked: lost + (found?.total ?? 0) };
}

async function refuseLosses(transaction: Transaction, { round, technology }: Change, at: Date) {
  const refused = await transaction
    .update(technologyChanges)
    .set({ refusedAt: at })
    .where(
      and(
        eq(technologyChanges.round, round),
        eq(technologyChanges.technology, technology),
        eq(technologyChanges.change, 'stopped'),
        isNull(technologyChanges.deliveredAt),
        isNull(technologyChanges.refusedAt),
      ),
    )
    .returning({ domain: technologyChanges.domain });
  await transaction
    .update(technologyFacts)
    .set({ isUsed: true, missingSince: null })
    .where(
      and(
        eq(technologyFacts.technology, technology),
        sql`${technologyFacts.domain} = any(${sql.param(refused.map(({ domain }) => domain))}::text[])`,
      ),
    );
}

async function lockWatchers(transaction: Transaction, change: Change, at: Date) {
  const watching = await transaction
    .select({ id: trackedSignals.id, settings: trackedSignals.settings })
    .from(trackedSignals)
    .where(
      and(
        eq(trackedSignals.kind, 'technology_changed'),
        isNotNull(trackedSignals.enabledSince),
        isNull(trackedSignals.deletedAt),
        sql`${trackedSignals.settings} -> 'technologies' ? ${change.technology}`,
      ),
    );
  const signalIds = watching.flatMap(({ id, settings }) =>
    settings.kind === 'technology_changed' && matchesChange(settings, change) ? [id] : [],
  );
  return lockSignalsInOrder(transaction, { signalIds, at });
}

async function recordChange(transaction: Transaction, change: Change, signal: Signal, at: Date) {
  const { domain, episode, technology } = change;
  const hit = await recordHit(transaction, {
    ...{ workspaceId: signal.workspaceId, signalId: signal.id, at },
    dedupeKey: `${domain} ${technology} ${change.change} ${String(episode)}`,
    happenedAt: change.detectedAt,
    company: { domain, name: '' },
    person: null,
    facts: { kind: 'technology_changed', technology, change: change.change },
    source: 'website_check',
  });
  return hit.status === 'recorded' && hit.eventId !== null;
}

async function deliver(
  transaction: Transaction,
  change: Change,
  at: Date,
): Promise<DeliveredChange> {
  const errors: unknown[] = [];
  let started = 0;
  for (const signal of await lockWatchers(transaction, change, at)) {
    try {
      const isStarted = await transaction.transaction((savepoint) =>
        recordChange(savepoint, change, signal, at),
      );
      started += isStarted ? 1 : 0;
    } catch (error) {
      errors.push(error);
    }
  }
  const isOver = at.getTime() - change.detectedAt.getTime() > giveUpAfterMs;
  if (errors.length === 0 || isOver) {
    await transaction
      .update(technologyChanges)
      .set({ deliveredAt: at })
      .where(eq(technologyChanges.id, change.id));
  }
  return { status: 'delivered', changeId: change.id, started, errors };
}

export function deliverNextChange(
  database: Database,
  { at, exceptIds }: { at: Date; exceptIds: readonly string[] },
): Promise<DeliveredChange> {
  return database.transaction(async (transaction): Promise<DeliveredChange> => {
    const change = await lockNextChange(transaction, { at, exceptIds });
    if (change === undefined) {
      return { status: 'none' };
    }
    if (change.change === 'stopped') {
      const { checked, lost } = await countLosses(transaction, change);
      if (lost >= fewestLost && lost > checked * mostLostShare) {
        await refuseLosses(transaction, change, at);
        const { id: changeId, technology } = change;
        return { status: 'refused', changeId, technology, lost, checked };
      }
    }
    return deliver(transaction, change, at);
  });
}
