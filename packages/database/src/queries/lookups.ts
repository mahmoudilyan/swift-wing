import type { CompanyFacts } from '@swift-wing/shared';
import { and, asc, desc, eq, getTableColumns, inArray, lte, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Database, Transaction } from '../create-database.ts';
import { attempts, lookups, runs, sheets } from '../schema/index.ts';
import { hasCell } from './cells.ts';
import type { Lookup } from './cells.ts';
import { addUsage, fitsAllowance, lockCredits } from './credits.ts';
import type { Credits } from './credits.ts';
import { findKnownFact } from './known-facts.ts';
import { lockRun } from './run-status.ts';
import { lockUsage, usageMonth } from './usage.ts';

export type LookupRequest = {
  workspaceId: string;
  runId: string;
  rowId: string;
  pass: number;
  position: number;
  endpointId: string;
  inputHash: string;
  priceMicros: number;
  tokenFingerprint: string;
  at: Date;
};

export type Reservation =
  | { kind: 'send'; lookupId: string }
  | { kind: 'repeat'; lookupId: string }
  | { kind: 'closed'; lookupId: string }
  | { kind: 'wait' | 'run_not_running' | 'no_room' | 'no_allowance' | 'not_found' };

export type LookupAnswer = {
  status: 'found' | 'not_found' | 'failed';
  costMicros: number;
  costSource?: 'treg' | 'assumed';
  value?: string;
  verification?: 'verified' | 'unverified' | 'no_status';
  facts?: CompanyFacts;
  failureReason?: string;
  servedVia?: string;
  tregCallId?: string;
};

export type LookupReference = { workspaceId: string; runId: string; lookupId: string };

export type LookupSettlement = LookupReference & {
  rowId: string;
  answer: LookupAnswer | { status: 'unknown'; failureReason: string; tregCallId?: string };
};

type Money = { reservedMicros: number; spentMicros: number };

async function findTriedLookup(
  transaction: Transaction,
  { runId, rowId, pass, position }: LookupRequest,
) {
  const [lookup] = await transaction
    .select(getTableColumns(lookups))
    .from(attempts)
    .innerJoin(lookups, eq(lookups.id, attempts.lookupId))
    .where(
      and(
        eq(attempts.runId, runId),
        eq(attempts.rowId, rowId),
        eq(attempts.pass, pass),
        eq(attempts.position, position),
      ),
    );
  return lookup;
}

async function findSharedLookup(
  transaction: Transaction,
  { runId, pass, endpointId, inputHash }: LookupRequest,
) {
  const isAnswered = inArray(lookups.status, ['found', 'not_found']);
  const [lookup] = await transaction
    .select()
    .from(lookups)
    .where(
      and(
        eq(lookups.runId, runId),
        eq(lookups.endpointId, endpointId),
        eq(lookups.inputHash, inputHash),
        or(isAnswered, eq(lookups.pass, pass)),
      ),
    )
    .orderBy(desc(isAnswered), asc(lookups.status), desc(lookups.pass))
    .limit(1);
  return lookup;
}

function reservationFrom(
  lookup: Lookup | undefined,
  { rowId }: LookupRequest,
): Reservation | undefined {
  if (lookup === undefined || lookup.status === 'waiting') {
    return undefined;
  }
  if (lookup.status !== 'in_progress') {
    return { kind: 'closed', lookupId: lookup.id };
  }
  return lookup.ownerRowId === rowId ? { kind: 'repeat', lookupId: lookup.id } : { kind: 'wait' };
}

function isOver(limitMicros: number | null, money: Money, priceMicros: number) {
  return (
    limitMicros !== null && money.spentMicros + money.reservedMicros + priceMicros > limitMicros
  );
}

async function findRefusal(
  transaction: Transaction,
  { runId, priceMicros }: LookupRequest,
  credits: Credits,
) {
  const [run] = await transaction.select().from(runs).where(eq(runs.id, runId));
  if (run === undefined) {
    return 'not_found';
  }
  if (run.status !== 'running') {
    return 'run_not_running';
  }
  if (isOver(run.spendingLimitMicros, run, priceMicros)) {
    return 'no_room';
  }
  return fitsAllowance(credits, priceMicros) ? undefined : 'no_allowance';
}

async function saveAttempt(
  transaction: Transaction,
  { runId, rowId, pass, position }: LookupRequest,
  { lookupId, reused }: { lookupId: string; reused: boolean },
) {
  await transaction
    .insert(attempts)
    .values({ runId, rowId, pass, position, lookupId, reused })
    .onConflictDoUpdate({
      target: [attempts.runId, attempts.rowId, attempts.pass, attempts.position],
      set: { lookupId, reused, outcome: null, reason: null },
    });
}

async function openLookup(
  transaction: Transaction,
  request: LookupRequest,
  waitingId: string | undefined,
) {
  const { runId, rowId, pass, endpointId, inputHash, priceMicros, tokenFingerprint, at } = request;
  const reservation = {
    status: 'in_progress',
    ownerRowId: rowId,
    usageMonth: usageMonth(at),
    tokenFingerprint,
    reservedMicros: priceMicros,
    rateLimitedUntil: null,
  } as const;
  if (waitingId !== undefined) {
    await transaction.update(lookups).set(reservation).where(eq(lookups.id, waitingId));
    await transaction
      .update(attempts)
      .set({ reused: ne(attempts.rowId, rowId) })
      .where(eq(attempts.lookupId, waitingId));
    return waitingId;
  }
  const [lookup] = await transaction
    .insert(lookups)
    .values({ ...reservation, runId, pass, endpointId, inputHash })
    .returning({ id: lookups.id });
  if (lookup === undefined) {
    throw new Error('The lookup was not created');
  }
  return lookup.id;
}

async function addMoney(
  transaction: Transaction,
  { workspaceId, runId, month }: { workspaceId: string; runId: string; month: string },
  { reservedMicros, spentMicros }: Money,
) {
  await addUsage(transaction, { workspaceId, month }, { reservedMicros, spentMicros });
  await transaction
    .update(runs)
    .set({
      reservedMicros: sql`${runs.reservedMicros} + ${reservedMicros}`,
      spentMicros: sql`${runs.spentMicros} + ${spentMicros}`,
    })
    .where(eq(runs.id, runId));
}

type Place = { waitingId: string | undefined; isTried: boolean };

async function openAttempt(
  transaction: Transaction,
  request: LookupRequest,
  { isTried, waitingId }: Place,
) {
  const lookupId = await openLookup(transaction, request, waitingId);
  if (!isTried) {
    await saveAttempt(transaction, request, { lookupId, reused: false });
  }
  return lookupId;
}

async function closeWithKnownFact(
  transaction: Transaction,
  request: LookupRequest,
  place: Place,
): Promise<Reservation | undefined> {
  const known = await findKnownFact(transaction, request);
  if (known?.kind !== 'known') {
    return known;
  }
  const { value } = known;
  const lookupId = await openAttempt(transaction, { ...request, priceMicros: 0 }, place);
  await transaction
    .update(lookups)
    .set({
      status: value === null ? 'not_found' : 'found',
      value,
      costMicros: 0,
      costSource: 'treg',
      finishedAt: sql`clock_timestamp()`,
    })
    .where(eq(lookups.id, lookupId));
  return { kind: 'closed', lookupId };
}

async function reserveMoney(
  transaction: Transaction,
  request: LookupRequest,
  { credits, place }: { credits: Credits; place: Place },
): Promise<Reservation> {
  const refusal = await findRefusal(transaction, request, credits);
  if (refusal !== undefined) {
    return { kind: refusal };
  }
  const { at, priceMicros, runId, workspaceId } = request;
  const lookupId = await openAttempt(transaction, request, place);
  await addMoney(
    transaction,
    { workspaceId, runId, month: usageMonth(at) },
    { reservedMicros: priceMicros, spentMicros: 0 },
  );
  return { kind: 'send', lookupId };
}

export function reserveLookup(database: Database, request: LookupRequest): Promise<Reservation> {
  const { workspaceId, runId } = request;
  const month = usageMonth(request.at);
  return database.transaction(async (transaction): Promise<Reservation> => {
    if (!(await hasCell(transaction, request))) {
      return { kind: 'not_found' };
    }
    const credits = await lockCredits(transaction, { workspaceId, month });
    await lockRun(transaction, runId);
    const tried = await findTriedLookup(transaction, request);
    const lookup = tried ?? (await findSharedLookup(transaction, request));
    const saved = reservationFrom(lookup, request);
    if (saved !== undefined) {
      if (tried === undefined && saved.kind === 'closed') {
        await saveAttempt(transaction, request, { lookupId: saved.lookupId, reused: true });
      }
      return saved;
    }
    const place = { waitingId: lookup?.id, isTried: tried !== undefined };
    return (
      (await closeWithKnownFact(transaction, request, place)) ??
      (await reserveMoney(transaction, request, { credits, place }))
    );
  });
}

function changeLookup(
  database: Database,
  { workspaceId, runId, lookupId }: LookupReference,
  { from, to }: { from: SQL | undefined; to: PgUpdateSetSource<typeof lookups> },
) {
  return database.transaction(async (transaction) => {
    const [saved] = await transaction
      .select({ month: lookups.usageMonth })
      .from(lookups)
      .innerJoin(runs, eq(runs.id, lookups.runId))
      .innerJoin(sheets, eq(sheets.id, runs.sheetId))
      .where(
        and(eq(lookups.id, lookupId), eq(runs.id, runId), eq(sheets.workspaceId, workspaceId)),
      );
    if (saved === undefined) {
      return false;
    }
    const { month } = saved;
    await lockUsage(transaction, { workspaceId, month });
    await lockRun(transaction, runId);
    const [difference] = await transaction
      .update(lookups)
      .set(to)
      .where(and(eq(lookups.id, lookupId), eq(lookups.usageMonth, month), from))
      .returning({
        reservedMicros: sql`new.reserved_micros - old.reserved_micros`.mapWith(Number),
        spentMicros: sql`coalesce(new.cost_micros, 0) - coalesce(old.cost_micros, 0)`.mapWith(
          Number,
        ),
      });
    if (difference === undefined) {
      return false;
    }
    await addMoney(transaction, { workspaceId, runId, month }, difference);
    return true;
  });
}

export function isOpenFor(rowId: string) {
  return and(eq(lookups.status, 'in_progress'), eq(lookups.ownerRowId, rowId));
}

function closedColumns(answer: LookupSettlement['answer']) {
  const cost =
    answer.status === 'unknown'
      ? { costMicros: sql`${lookups.reservedMicros}`, costSource: 'assumed' as const }
      : { costSource: answer.costSource ?? ('treg' as const) };
  return {
    ...answer,
    ...cost,
    failureReason: answer.failureReason ?? null,
    reservedMicros: 0,
    finishedAt: sql`clock_timestamp()`,
  };
}

export function settleLookup(
  database: Database,
  { rowId, answer, ...reference }: LookupSettlement,
): Promise<boolean> {
  return changeLookup(database, reference, { from: isOpenFor(rowId), to: closedColumns(answer) });
}

export function releaseLookup(
  database: Database,
  {
    rowId,
    rateLimitedUntil,
    ...reference
  }: LookupReference & { rowId: string; rateLimitedUntil: Date | null },
): Promise<boolean> {
  return changeLookup(database, reference, {
    from: and(isOpenFor(rowId), lte(lookups.unansweredSends, 1)),
    to: {
      status: 'waiting',
      reservedMicros: 0,
      rateLimitedUntil,
      sendCount: 0,
      unansweredSends: 0,
      sentAt: null,
    },
  });
}

export function recoverLookup(
  database: Database,
  { answer, ...reference }: LookupReference & { answer: LookupAnswer },
): Promise<boolean> {
  return changeLookup(database, reference, {
    from: eq(lookups.status, 'unknown'),
    to: closedColumns(answer),
  });
}
