import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  beginRun,
  changeRunStatus,
  deleteLeads,
  editCell,
  findLookup,
  findLookupInput,
  findRowAttempts,
  findRowInputs,
  findRun,
  listLookups,
  listRunCells,
  readRun,
  recordRecoverySend,
  recordRefusedSend,
  recordSend,
  releaseLookup,
  requeueRow,
  reserveLookup,
  saveCellResult,
  saveRowInput,
  settleLookup,
  skipEndpoint,
  takeRows,
} from '../src/index.ts';
import { workspaces } from '../src/schema/index.ts';
import {
  at,
  createEnrichedList,
  createLeads,
  createWorkspace,
  finishRow,
  firstEndpointId,
  firstPriceMicros,
  openRun,
  reserveFirst,
  rowAt,
} from './enriched-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const tokenFingerprint = 'fingerprint';
const day = 24 * 60 * 60 * 1000;

function rowIdsOf(taken: Awaited<ReturnType<typeof takeRows>>) {
  return taken.kind === 'rows' ? taken.rows.map(({ rowId }) => rowId) : [];
}

test('takes rows in list order and freezes what they are looked up with', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();

  const taken = await openRun(database, run, { limit: 2 });
  await editCell(database, {
    workspaceId: list.workspaceId,
    rowId: rowAt(list, 0),
    columnId: list.companyColumnId,
    value: 'Changed',
  });

  expect(taken).toEqual({
    kind: 'rows',
    positions: [1, 2, 3, 4],
    rows: [
      { rowId: rowAt(list, 0), pass: 1, needed: 'domain' },
      { rowId: rowAt(list, 1), pass: 1, needed: 'domain' },
    ],
  });
  expect(await findRowInputs(database, { ...run, rowId: rowAt(list, 0) })).toEqual({
    name: 'Lead 1',
    company: 'Company 1',
  });
});

test('gives back rows that a lost workflow had open, and never the open ones', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await openRun(database, run, { limit: 2 });

  const again = await takeRows(database, {
    ...run,
    at,
    limit: 3,
    openRowIds: [rowAt(list, 1)],
  });

  expect(rowIdsOf(again)).toEqual([rowAt(list, 0), rowAt(list, 2), rowAt(list, 3)]);
});

test('takes a row with an open lookup first, whatever the limit is', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun({ limitMicros: 1000 });
  await openRun(database, run, { limit: 5 });
  await reserveFirst(database, { ...run, rowId: rowAt(list, 3) });
  await requeueRow(database, { ...run, rowId: rowAt(list, 3), neededMicros: null });

  const taken = await takeRows(database, { ...run, at, limit: 5, openRowIds: [] });

  expect(rowIdsOf(taken)).toContain(rowAt(list, 3));
});

test('opens only as many rows as the limit has room for', async () => {
  const list = await createEnrichedList(database, { leads: createLeads(50) });
  const run = await list.startRun({ limitMicros: 3 * firstPriceMicros });

  expect(rowIdsOf(await openRun(database, run))).toHaveLength(3);
});

test('waits while rows are open, then says which limit is in the way', async () => {
  const list = await createEnrichedList(database, { leads: createLeads(3) });
  const run = await list.startRun({ limitMicros: firstPriceMicros + 100 });
  const rowId = rowAt(list, 0);
  await openRun(database, run, { limit: 1 });
  await reserveFirst(database, { ...run, rowId });

  expect(await takeRows(database, { ...run, at, limit: 5, openRowIds: [rowId] })).toEqual({
    kind: 'wait',
  });
  await settleOpen(run);
  await saveCellResult(database, { ...run, rowId, result: { status: 'not_found' } });

  expect(await takeRows(database, { ...run, at, limit: 5, openRowIds: [] })).toEqual({
    kind: 'blocked',
    reason: 'spending_limit',
    revision: 1,
  });
});

async function settleOpen(run: { workspaceId: string; runId: string }) {
  for (const { lookupId, reservedMicros, rowId } of await listLookups(database, {
    ...run,
    status: 'in_progress',
  })) {
    await settleLookup(database, {
      ...run,
      rowId,
      lookupId,
      answer: { status: 'not_found', costMicros: reservedMicros },
    });
  }
}

test.each([
  { limitMicros: 1000, name: 'both limits are full' },
  { limitMicros: 1_000_000, name: 'the credits are used up' },
])('names the credits as the reason when $name', async ({ limitMicros }) => {
  const list = await createEnrichedList(database, { monthlyAllowanceMicros: 1000 });
  const run = await list.startRun({ limitMicros });
  await openRun(database, run, { limit: 1 });
  await reserveFirst(database, { ...run, rowId: rowAt(list, 0) });
  await settleOpen(run);
  await saveCellResult(database, {
    ...run,
    rowId: rowAt(list, 0),
    result: { status: 'not_found' },
  });

  expect(await takeRows(database, { ...run, at, limit: 5, openRowIds: [] })).toMatchObject({
    kind: 'blocked',
    reason: 'workspace_allowance',
  });
});

test('leaves a row alone that needs more than there is room for', async () => {
  const list = await createEnrichedList(database, { leads: createLeads(2) });
  const run = await list.startRun({ limitMicros: 5000 });
  await openRun(database, run);
  await requeueRow(database, { ...run, rowId: rowAt(list, 0), neededMicros: 5001 });
  await requeueRow(database, { ...run, rowId: rowAt(list, 1), neededMicros: null });

  const taken = await takeRows(database, { ...run, at, limit: 5, openRowIds: [] });
  expect(rowIdsOf(taken)).toEqual([rowAt(list, 1)]);

  await changeRunStatus(database, { ...run, revision: 1, from: 'running', to: 'stopping' });
  await changeRunStatus(database, { ...run, revision: 2, from: 'stopping', to: 'stopped' });
  await changeRunStatus(database, { ...run, revision: 3, from: 'stopped', to: 'starting' });
  expect(rowIdsOf(await openRun(database, run))).toHaveLength(2);
});

test('skips deleted leads and finishes', async () => {
  const list = await createEnrichedList(database, { leads: createLeads(450) });
  const run = await list.startRun();
  await deleteLeads(database, {
    ...list.reference,
    selection: { kind: 'rows', rowIds: list.rowIds.slice(0, 449) },
  });

  expect(rowIdsOf(await openRun(database, run))).toEqual([rowAt(list, 449)]);
  await finishRow(database, { ...run, rowId: rowAt(list, 449) }, 'found');

  expect(await takeRows(database, { ...run, at, limit: 5, openRowIds: [] })).toEqual({
    kind: 'done',
    revision: 1,
  });
  expect((await findRun(database, run))?.counts).toMatchObject({ skipped: 449, found: 1 });
});

test('pauses for us when no provider is left', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await beginRun(database, run);
  const endpoints = [
    firstEndpointId,
    'trykitt.people.email.find',
    'quickenrich.people.email.find',
    'tomba.people.email.find',
  ];
  const left: number[] = [];
  for (const endpointId of [...endpoints, ...endpoints]) {
    left.push(await skipEndpoint(database, { ...run, endpointId }));
  }

  expect(left).toEqual([3, 2, 1, 0, 0, 0, 0, 0]);
  expect(await takeRows(database, { ...run, at, limit: 5, openRowIds: [] })).toMatchObject({
    kind: 'blocked',
    reason: 'service_unavailable',
  });
});

test('reads one step with the inputs, the price and what the row has cost', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await openRun(database, run);
  const rowId = rowAt(list, 0);
  await saveRowInput(database, { ...run, rowId, name: 'domain', value: 'example.com' });
  await finishRow(database, { ...run, rowId }, 'not_found');
  const key = { ...run, rowId, pass: 1, position: 2 };

  expect(await findLookupInput(database, key)).toMatchObject({
    inputs: { name: 'Lead 1', company: 'Company 1', domain: 'example.com' },
    output: 'work_email',
    endpointId: 'trykitt.people.email.find',
    priceMicros: 5000,
    rowLimitMicros: 100_000,
    spentMicros: 0,
    isDeleted: false,
    isSkipped: false,
    attempt: null,
  });
  expect(await findLookupInput(database, { ...key, position: 1 })).toMatchObject({
    attempt: { outcome: 'not_found' },
  });
  expect(await findRowAttempts(database, { ...run, rowId, pass: 1 })).toMatchObject({
    isDeleted: false,
    attempts: [{ outcome: 'not_found', endpointId: firstEndpointId, value: null }],
  });
  expect(await findLookupInput(database, { ...key, pass: 2 })).toBeUndefined();
});

test('hides a run from another workspace', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  const foreign = { ...run, workspaceId: await createWorkspace(database) };
  const row = { ...foreign, rowId: rowAt(list, 0) };

  expect(await readRun(database, foreign)).toBeUndefined();
  expect(await beginRun(database, foreign)).toBe(false);
  await openRun(database, run);
  expect(await takeRows(database, { ...foreign, at, limit: 5, openRowIds: [] })).toEqual({
    kind: 'not_running',
  });
  expect(await findRowInputs(database, row)).toBeUndefined();
  expect(await findRowAttempts(database, { ...row, pass: 1 })).toBeUndefined();
  expect(await skipEndpoint(database, { ...foreign, endpointId: firstEndpointId })).toBe(0);
  await requeueRow(database, { ...row, neededMicros: 1 });
  await saveRowInput(database, { ...row, name: 'domain', value: 'example.com' });
  const lookupId = await reserveFirst(database, { ...run, rowId: row.rowId });
  expect(await findLookup(database, { ...foreign, lookupId })).toBeUndefined();
  expect(await listLookups(database, { ...foreign, status: 'in_progress' })).toEqual([]);
  expect(await recordSend(database, { ...row, lookupId, at, tokenFingerprint })).toEqual({
    kind: 'closed',
  });
  const [cell] = await listRunCells(database, run);
  expect(cell).toMatchObject({ status: 'running', neededMicros: null });
  expect(cell?.inputs).not.toHaveProperty('domain');
});

async function openLookup() {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await openRun(database, run);
  const rowId = rowAt(list, 0);
  const lookupId = await reserveFirst(database, { ...run, rowId });
  const lookup = { ...run, rowId, lookupId };
  const send = (when = at, fingerprint = tokenFingerprint) =>
    recordSend(database, { ...lookup, at: when, tokenFingerprint: fingerprint });
  return { list, run, lookup, send };
}

test('allows three sends within a day, with one token', async () => {
  const { send } = await openLookup();

  expect(await send(at, 'other')).toEqual({ kind: 'unsent' });
  expect(await send()).toEqual({ kind: 'send', sendCount: 1 });
  expect(await send(at, 'other')).toEqual({ kind: 'expired' });
  expect(await send(new Date(at.getTime() + day))).toEqual({ kind: 'expired' });
  expect(await send(new Date(at.getTime() + day - 1000))).toEqual({ kind: 'send', sendCount: 2 });
  expect(await send()).toEqual({ kind: 'send', sendCount: 3 });
  expect(await send()).toEqual({ kind: 'expired' });
});

test('gives a lookup back when every send was refused, so nothing is charged for it', async () => {
  const { lookup, send } = await openLookup();
  const refuse = () =>
    recordRefusedSend(database, { ...lookup, countsAsSend: true, rateLimitedUntil: null });
  await send();
  await refuse();

  expect(await send(at, 'other')).toEqual({ kind: 'unsent' });
  expect(await send(new Date(at.getTime() + day))).toEqual({ kind: 'unsent' });
  for (const sendCount of [2, 3]) {
    expect(await send()).toEqual({ kind: 'send', sendCount });
    await refuse();
  }
  expect(await send()).toEqual({ kind: 'unsent' });
});

test('never sends more than three times in parallel', async () => {
  const { send } = await openLookup();

  const results = await Promise.all(Array.from({ length: 10 }, () => send()));

  expect(results.filter(({ kind }) => kind === 'send')).toHaveLength(3);
});

test('never releases a lookup that was sent before without an answer', async () => {
  const { lookup, run, send } = await openLookup();
  await send();
  await send();

  expect(await releaseLookup(database, { ...lookup, rateLimitedUntil: null })).toBe(false);
  const refused = { ...lookup, countsAsSend: false, rateLimitedUntil: null };
  expect(await recordRefusedSend(database, refused)).toEqual({
    sendCount: 1,
    unansweredSends: 1,
  });
  expect((await findRun(database, run))?.run.reservedMicros).toBe(firstPriceMicros);
});

test('releases a lookup whose only send was refused', async () => {
  const { lookup, run, send } = await openLookup();
  await send();

  expect(await releaseLookup(database, { ...lookup, rateLimitedUntil: null })).toBe(true);
  expect((await findRun(database, run))?.run.reservedMicros).toBe(0);
  expect(await findLookup(database, lookup)).toMatchObject({
    status: 'waiting',
    sendCount: 0,
    unansweredSends: 0,
  });
});

test('allows one more send to recover an unknown answer', async () => {
  const { lookup, send } = await openLookup();
  const { rowId, ...reference } = lookup;
  const recover = (when = at) =>
    recordRecoverySend(database, { ...reference, at: when, tokenFingerprint });
  await send();
  await send();
  await send();
  expect(await recover()).toBe(false);
  await settleLookup(database, {
    ...reference,
    rowId,
    answer: { status: 'unknown', failureReason: 'timed_out' },
  });

  expect(await recover(new Date(at.getTime() + day))).toBe(false);
  expect(await recover()).toBe(true);
  expect(await recover()).toBe(false);
});

test('holds the limit of the run and of the month with many parallel reservations', async () => {
  const list = await createEnrichedList(database, {
    leads: createLeads(40),
    monthlyAllowanceMicros: 12 * firstPriceMicros,
  });
  const first = await list.startRun({
    selection: { kind: 'rows', rowIds: list.rowIds.slice(0, 20) },
    limitMicros: 5 * firstPriceMicros,
  });
  const second = await list.startRun({
    selection: { kind: 'rows', rowIds: list.rowIds.slice(20) },
  });
  await beginRun(database, first);
  await beginRun(database, second);
  const reserve = (run: typeof first, rowId: string) =>
    reserveLookup(database, {
      ...run,
      rowId,
      pass: 1,
      position: 1,
      endpointId: firstEndpointId,
      inputHash: rowId,
      priceMicros: firstPriceMicros,
      tokenFingerprint,
      at,
    });

  const results = await Promise.all([
    ...list.rowIds.slice(0, 20).map((rowId) => reserve(first, rowId)),
    ...list.rowIds.slice(20).map((rowId) => reserve(second, rowId)),
  ]);

  expect(results.filter(({ kind }) => kind === 'send')).toHaveLength(12);
  expect((await findRun(database, first))?.run.reservedMicros).toBeLessThanOrEqual(
    5 * firstPriceMicros,
  );
});

test('opens every row once when two workers ask at the same time', async () => {
  const list = await createEnrichedList(database, { leads: createLeads(30) });
  const run = await list.startRun({ limitMicros: 10 * firstPriceMicros });
  await beginRun(database, run);
  await database
    .update(workspaces)
    .set({ monthlyAllowanceMicros: 10 * firstPriceMicros })
    .where(eq(workspaces.id, list.workspaceId));

  await Promise.all(
    Array.from({ length: 4 }, () => takeRows(database, { ...run, at, limit: 10, openRowIds: [] })),
  );

  const cells = await listRunCells(database, run);
  expect(cells.filter(({ status }) => status === 'running')).toHaveLength(10);
  const { rows } = await database.execute(
    sql`select distinct pass from run_cells where run_id = ${run.runId}`,
  );
  expect(rows).toEqual([{ pass: 1 }]);
});
