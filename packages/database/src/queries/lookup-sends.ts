import { and, asc, eq, exists, gt, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { attempts, lookups, runCells, runs, sheets, waterfallVersions } from '../schema/index.ts';
import type { Lookup } from './cells.ts';
import { isOpenFor } from './lookups.ts';
import type { LookupReference } from './lookups.ts';
import type { RunReference } from './run-reference.ts';
import { ownsRun } from './run-reference.ts';

export const maximumSends = 3;
const keyLifetimeMs = 24 * 60 * 60 * 1000;

type OwnedLookup = LookupReference & { rowId: string };

export type SendPermission =
  { kind: 'send'; sendCount: number } | { kind: 'unsent' | 'expired' | 'closed' };

export type SendState = { sendCount: number; unansweredSends: number };

function ownsLookup(
  database: Pick<Database, 'select'>,
  { lookupId, rowId, ...reference }: OwnedLookup,
) {
  const owned = database
    .select({ id: runs.id })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(and(ownsRun(reference), eq(runs.id, lookups.runId)));
  return and(eq(lookups.id, lookupId), isOpenFor(rowId), exists(owned));
}

function isWithinKeyLifetime(at: Date) {
  return or(isNull(lookups.sentAt), gt(lookups.sentAt, new Date(at.getTime() - keyLifetimeMs)));
}

export async function recordSend(
  database: Database,
  { at, tokenFingerprint, ...lookup }: OwnedLookup & { at: Date; tokenFingerprint: string },
): Promise<SendPermission> {
  const owned = ownsLookup(database, lookup);
  const [sent] = await database
    .update(lookups)
    .set({
      sendCount: sql`${lookups.sendCount} + 1`,
      unansweredSends: sql`${lookups.unansweredSends} + 1`,
      sentAt: sql`coalesce(${lookups.sentAt}, ${at.toISOString()}::timestamptz)`,
      rateLimitedUntil: null,
    })
    .where(
      and(
        owned,
        eq(lookups.tokenFingerprint, tokenFingerprint),
        lt(lookups.sendCount, maximumSends),
        isWithinKeyLifetime(at),
      ),
    )
    .returning({ sendCount: lookups.sendCount });
  if (sent !== undefined) {
    return { kind: 'send', sendCount: sent.sendCount };
  }
  const [refused] = await database
    .select({ unansweredSends: lookups.unansweredSends })
    .from(lookups)
    .where(owned);
  if (refused === undefined) {
    return { kind: 'closed' };
  }
  return { kind: refused.unansweredSends === 0 ? 'unsent' : 'expired' };
}

export async function recordRefusedSend(
  database: Database,
  {
    countsAsSend,
    rateLimitedUntil,
    ...lookup
  }: OwnedLookup & { countsAsSend: boolean; rateLimitedUntil: Date | null },
): Promise<SendState | undefined> {
  const [state] = await database
    .update(lookups)
    .set({
      unansweredSends: sql`greatest(0, ${lookups.unansweredSends} - 1)`,
      rateLimitedUntil,
      ...(countsAsSend ? {} : { sendCount: sql`greatest(0, ${lookups.sendCount} - 1)` }),
    })
    .where(ownsLookup(database, lookup))
    .returning({ sendCount: lookups.sendCount, unansweredSends: lookups.unansweredSends });
  return state;
}

export async function recordRecoverySend(
  database: Database,
  {
    at,
    lookupId,
    tokenFingerprint,
    ...reference
  }: LookupReference & { at: Date; tokenFingerprint: string },
): Promise<boolean> {
  const owned = database
    .select({ id: runs.id })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(ownsRun(reference));
  const { rowCount } = await database
    .update(lookups)
    .set({ sendCount: sql`${lookups.sendCount} + 1` })
    .where(
      and(
        eq(lookups.id, lookupId),
        eq(lookups.runId, reference.runId),
        eq(lookups.status, 'unknown'),
        eq(lookups.tokenFingerprint, tokenFingerprint),
        lte(lookups.sendCount, maximumSends),
        isWithinKeyLifetime(at),
        exists(owned),
      ),
    );
  return rowCount === 1;
}

export async function listLookups(
  database: Database,
  { status, ...reference }: RunReference & { status: Lookup['status'] },
) {
  const found = await database
    .select({
      lookupId: lookups.id,
      rowId: lookups.ownerRowId,
      endpointId: lookups.endpointId,
      inputHash: lookups.inputHash,
      tregCallId: lookups.tregCallId,
      reservedMicros: lookups.reservedMicros,
      costMicros: lookups.costMicros,
      unansweredSends: lookups.unansweredSends,
      inputs: runCells.inputs,
      output: waterfallVersions.output,
    })
    .from(lookups)
    .innerJoin(runs, eq(runs.id, lookups.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .innerJoin(
      runCells,
      and(eq(runCells.runId, lookups.runId), eq(runCells.rowId, lookups.ownerRowId)),
    )
    .where(and(ownsRun(reference), eq(lookups.status, status)))
    .orderBy(asc(lookups.createdAt), asc(lookups.id));
  return found.map((lookup) => ({ ...lookup, inputs: lookup.inputs ?? {} }));
}

export type SavedLookup = Awaited<ReturnType<typeof listLookups>>[number];

export async function findLookup(
  database: Database,
  { lookupId, ...reference }: LookupReference,
): Promise<Lookup | undefined> {
  const [found] = await database
    .select({ lookup: lookups })
    .from(lookups)
    .innerJoin(runs, eq(runs.id, lookups.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(and(ownsRun(reference), eq(lookups.id, lookupId)));
  return found?.lookup;
}

export function listUnansweredRows(
  database: Database,
  { lookupId, ...reference }: LookupReference,
): Promise<{ rowId: string; pass: number; position: number }[]> {
  return database
    .select({ rowId: attempts.rowId, pass: attempts.pass, position: attempts.position })
    .from(attempts)
    .innerJoin(runs, eq(runs.id, attempts.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(
      runCells,
      and(
        eq(runCells.runId, attempts.runId),
        eq(runCells.rowId, attempts.rowId),
        eq(runCells.pass, attempts.pass),
      ),
    )
    .where(and(ownsRun(reference), eq(attempts.lookupId, lookupId), eq(runCells.status, 'error')))
    .orderBy(asc(attempts.rowId));
}
