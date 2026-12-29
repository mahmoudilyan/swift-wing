import { readRoundKey } from '@swift-wing/shared';
import { and, asc, eq, isNull, notInArray } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { fundingRounds } from '../schema/index.ts';
import { recordHit } from './signal-hits.ts';
import { listWatchingSignals, recordForSignals } from './watching-signals.ts';
import type { LockedSignal } from './watching-signals.ts';

type Round = typeof fundingRounds.$inferSelect;

export type DeliveredRound =
  { status: 'none' } | { status: 'delivered'; roundId: string; started: number; errors: unknown[] };

const giveUpAfterMs = 24 * 60 * 60 * 1000;

async function listWatchers(transaction: Transaction, { amountDollars, domain }: Round) {
  const watching = await listWatchingSignals(transaction, { kind: 'funding_raised', domain });
  return watching.flatMap(({ id, settings }) => {
    if (settings.kind !== 'funding_raised') {
      return [];
    }
    const { amountFrom } = settings;
    const fits = amountFrom === null || (amountDollars !== null && amountDollars >= amountFrom);
    return fits ? [id] : [];
  });
}

function recordRound(
  transaction: Transaction,
  { id: signalId, workspaceId }: LockedSignal,
  { domain, sourceId, ...raised }: Round,
  at: Date,
) {
  const { amountDollars: amount, happenedOn, investors, link, publishedAt, round } = raised;
  return recordHit(transaction, {
    ...{ workspaceId, signalId, at, person: null, source: 'news' },
    dedupeKey: readRoundKey({ domain, roundId: sourceId }),
    happenedAt: publishedAt,
    company: { domain, name: '' },
    facts: {
      ...{ kind: 'funding_raised', round, amount, investors, link },
      announcedOn: happenedOn,
    },
  });
}

async function deliver(transaction: Transaction, round: Round, at: Date): Promise<DeliveredRound> {
  const signalIds = await listWatchers(transaction, round);
  const { errors, started } = await recordForSignals(transaction, { signalIds, at }, (...given) =>
    recordRound(...given, round, at),
  );
  const isOver = at.getTime() - round.confirmedAt.getTime() > giveUpAfterMs;
  if (errors.length === 0 || isOver) {
    await transaction
      .update(fundingRounds)
      .set({ deliveredAt: at })
      .where(eq(fundingRounds.id, round.id));
  }
  return { status: 'delivered', roundId: round.id, started, errors };
}

export function deliverNextRound(
  database: Database,
  { at, exceptIds }: { at: Date; exceptIds: readonly string[] },
): Promise<DeliveredRound> {
  return database.transaction(async (transaction): Promise<DeliveredRound> => {
    const [round] = await transaction
      .select()
      .from(fundingRounds)
      .where(
        and(
          isNull(fundingRounds.deliveredAt),
          exceptIds.length === 0 ? undefined : notInArray(fundingRounds.id, [...exceptIds]),
        ),
      )
      .orderBy(asc(fundingRounds.confirmedAt), asc(fundingRounds.id))
      .limit(1)
      .for('no key update', { skipLocked: true });
    return round === undefined ? { status: 'none' } : deliver(transaction, round, at);
  });
}
