import { monthAfter, signalPriceMicros, toMicros } from '@swift-wing/shared';
import type { SignalHoldReason, SignalKind, SignalSettings } from '@swift-wing/shared';
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { sheets, signalHits, trackedSignals, workspaces } from '../schema/index.ts';
import { fitsAllowance, listCredits, lockCredits, spendSignalCredits } from './credits.ts';
import type { Credits } from './credits.ts';
import { isOneOf } from './id-lists.ts';
import { monthStart, usageMonth } from './usage.ts';

type Reader = Pick<Database, 'select'>;
type Signal = typeof trackedSignals.$inferSelect;
type Paid = Pick<Signal, 'creditsPerMonth' | 'id' | 'kind' | 'workspaceId'>;

export type CheckableSignal = {
  signalId: string;
  workspaceId: string;
  sheetId: string;
  settings: SignalSettings;
  enabledSince: Date;
};

const noCredits = { allowanceMicros: 0, reservedMicros: 0, spentMicros: 0 };

function monthEnd(at: Date) {
  return new Date(`${monthAfter(usageMonth(at))}T00:00:00Z`);
}

async function sumSignalPrices(
  database: Reader,
  { isChosen, at }: { isChosen: SQL; at: Date },
): Promise<Map<string, number>> {
  const rows = await database
    .select({
      signalId: signalHits.signalId,
      micros: sql`sum(${signalHits.creditMicros})`.mapWith(Number),
    })
    .from(signalHits)
    .where(
      and(
        isChosen,
        gte(signalHits.createdAt, monthStart(at)),
        lt(signalHits.createdAt, monthEnd(at)),
      ),
    )
    .groupBy(signalHits.signalId);
  return new Map(rows.map(({ signalId, micros }) => [signalId, micros]));
}

export async function countWaiting(
  database: Reader,
  signalIds: readonly string[],
): Promise<Map<string, number>> {
  const rows = await database
    .select({ signalId: signalHits.signalId, waiting: count() })
    .from(signalHits)
    .where(and(isOneOf(signalHits.signalId, signalIds), isNotNull(signalHits.waitingSince)))
    .groupBy(signalHits.signalId);
  return new Map(rows.map(({ signalId, waiting }) => [signalId, waiting]));
}

function findStop(
  { creditsPerMonth, kind }: Pick<Signal, 'creditsPerMonth' | 'kind'>,
  {
    credits,
    spentMicros,
    waiting = 0,
  }: { credits: Credits | undefined; spentMicros: number; waiting?: number | undefined },
): Extract<SignalHoldReason, 'monthly_limit' | 'no_credits'> | null {
  const priceMicros = signalPriceMicros[kind];
  if (priceMicros === 0) {
    return null;
  }
  const neededMicros = priceMicros * (waiting + 1);
  if (spentMicros + neededMicros > toMicros(creditsPerMonth ?? 0)) {
    return 'monthly_limit';
  }
  return credits !== undefined && fitsAllowance(credits, neededMicros) ? null : 'no_credits';
}

export async function lockSignalCredits(
  transaction: Transaction,
  { signals, at }: { signals: readonly Paid[]; at: Date },
): Promise<void> {
  const paid = signals.filter(({ kind }) => signalPriceMicros[kind] > 0);
  for (const workspaceId of [...new Set(paid.map((signal) => signal.workspaceId))].toSorted()) {
    await lockCredits(transaction, { workspaceId, month: usageMonth(at) });
  }
}

export async function findPaymentHold(
  transaction: Transaction,
  signal: Paid,
  at: Date,
): Promise<SignalHoldReason | null> {
  if (signalPriceMicros[signal.kind] === 0) {
    return null;
  }
  const { id, workspaceId } = signal;
  const credits = await lockCredits(transaction, { workspaceId, month: usageMonth(at) });
  const spent = await sumSignalPrices(transaction, { isChosen: eq(signalHits.signalId, id), at });
  return findStop(signal, { credits, spentMicros: spent.get(id) ?? 0 });
}

export async function paySignal(
  transaction: Transaction,
  { kind, workspaceId }: Paid,
  at: Date,
): Promise<number> {
  const spentMicros = signalPriceMicros[kind];
  if (spentMicros > 0) {
    await spendSignalCredits(transaction, { workspaceId, month: usageMonth(at), spentMicros });
  }
  return spentMicros;
}

async function readMoney(
  database: Reader,
  { signals, at }: { signals: readonly Signal[]; at: Date },
) {
  const paid = signals.filter(({ kind }) => signalPriceMicros[kind] > 0);
  if (paid.length === 0) {
    return { credits: new Map<string, Credits>(), spent: new Map<string, number>() };
  }
  const workspaceIds = [...new Set(paid.map(({ workspaceId }) => workspaceId))];
  const signalIds = paid.map(({ id }) => id);
  const [credits, spent] = await Promise.all([
    listCredits(database, { workspaceIds, month: usageMonth(at) }),
    sumSignalPrices(database, { isChosen: inArray(signalHits.signalId, signalIds), at }),
  ]);
  return { credits, spent };
}

export async function countAffordable(
  database: Reader,
  { signal, at }: { signal: Signal; at: Date },
): Promise<number> {
  const priceMicros = signalPriceMicros[signal.kind];
  if (priceMicros === 0) {
    return Number.POSITIVE_INFINITY;
  }
  const money = await readMoney(database, { signals: [signal], at });
  const credits = money.credits.get(signal.workspaceId);
  const ownMicros = toMicros(signal.creditsPerMonth ?? 0) - (money.spent.get(signal.id) ?? 0);
  const { allowanceMicros, reservedMicros, spentMicros } = credits ?? noCredits;
  const leftMicros =
    allowanceMicros === null ? ownMicros : allowanceMicros - spentMicros - reservedMicros;
  return Math.max(0, Math.floor(Math.min(ownMicros, leftMicros) / priceMicros));
}

export async function createStopReader(
  database: Reader,
  {
    signals,
    at,
    waiting,
  }: { signals: readonly Signal[]; at: Date; waiting?: ReadonlyMap<string, number> },
) {
  const { credits, spent } = await readMoney(database, { signals, at });
  return (signal: Signal) => {
    const spentMicros = spent.get(signal.id) ?? 0;
    const reason = findStop(signal, {
      ...{ credits: credits.get(signal.workspaceId), spentMicros },
      waiting: waiting?.get(signal.id),
    });
    return { reason, spentMicros };
  };
}

export async function listCheckableSignals(
  database: Reader,
  { kind, at }: { kind: SignalKind; at: Date },
): Promise<CheckableSignal[]> {
  const found = await database
    .select({ signal: trackedSignals })
    .from(trackedSignals)
    .innerJoin(sheets, and(eq(sheets.id, trackedSignals.sheetId), isNull(sheets.deletedAt)))
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, trackedSignals.workspaceId), isNull(workspaces.deletedAt)),
    )
    .where(
      and(
        eq(trackedSignals.kind, kind),
        isNotNull(trackedSignals.enabledSince),
        isNull(trackedSignals.deletedAt),
      ),
    )
    .orderBy(asc(trackedSignals.id));
  const signals = found.map(({ signal }) => signal);
  const waiting = await countWaiting(
    database,
    signals.map(({ id }) => id),
  );
  const readStop = await createStopReader(database, { signals, at, waiting });
  return signals.flatMap((signal) => {
    const { enabledSince, id: signalId, settings, sheetId, workspaceId } = signal;
    return enabledSince === null || readStop(signal).reason !== null
      ? []
      : [{ signalId, workspaceId, sheetId, settings, enabledSince }];
  });
}
