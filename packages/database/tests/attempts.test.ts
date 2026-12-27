import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { listAttempts, recoverLookup, saveAttemptOutcome } from '../src/index.ts';
import { runs } from '../src/schema/index.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { readMoney, startRunningRun } from './running-run.ts';

const database = await openTestDatabase();

test('records skipped steps', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(0), pass: 1 };
  const lookupId = await run.send(0, { position: 2 });
  await run.send(0, { position: 2, pass: 2 });
  await run.send(1, { position: 2 });
  const skipped = { ...row, position: 1, outcome: 'missing_input', reason: 'domain' } as const;

  expect(await saveAttemptOutcome(database, skipped)).toBe(true);
  expect(await saveAttemptOutcome(database, skipped)).toBe(true);
  expect(await saveAttemptOutcome(database, { ...row, position: 2, outcome: 'accepted' })).toBe(
    true,
  );
  expect(await saveAttemptOutcome(database, { ...row, position: 3, outcome: 'accepted' })).toBe(
    false,
  );

  const tried = await listAttempts(database, row);
  expect(tried.map(({ attempt }) => attempt)).toMatchObject([
    { position: 1, lookupId: null, outcome: 'missing_input', reason: 'domain' },
    { position: 2, lookupId, outcome: 'accepted', reason: null },
    { position: 2, pass: 2, outcome: null },
  ]);
  const otherRow = await listAttempts(database, { ...row, rowId: run.rowIdAt(1) });
  expect(otherRow.map(({ attempt }) => attempt)).toMatchObject([{ position: 2, outcome: null }]);
});

test('records why an answer was rejected', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(0), pass: 1 };
  const lookupId = await run.send(0);
  const rejected = { position: 1, outcome: 'rejected', reason: 'unverified' } as const;

  expect(await saveAttemptOutcome(database, { ...row, ...rejected })).toBe(true);

  const tried = await listAttempts(database, row);
  expect(tried.map(({ attempt }) => attempt)).toMatchObject([{ ...rejected, lookupId }]);
});

test('records a step over the row limit while its lookup waits', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(0), pass: 1 };
  const lookupId = await run.send(0, { inputHash: 'shared' });
  await run.release(0, lookupId);
  const skipped = { ...row, position: 1, outcome: 'over_row_limit' } as const;

  expect(await saveAttemptOutcome(database, skipped)).toBe(true);
  expect(await saveAttemptOutcome(database, skipped)).toBe(true);

  expect(await listAttempts(database, row)).toMatchObject([
    { attempt: { position: 1, lookupId: null, outcome: 'over_row_limit' }, lookup: null },
  ]);
  expect(await run.reserve(1, { inputHash: 'shared' })).toEqual({ kind: 'send', lookupId });
});

test('a skipped step never drops a lookup that was sent meanwhile', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(0), pass: 1 };
  const lookupId = await run.send(0);
  await run.release(0, lookupId);

  const pending = await database.transaction(async (transaction) => {
    await transaction.select({ id: runs.id }).from(runs).where(eq(runs.id, runId)).for('update');
    const sent = run.reserve(0);
    await waitForLockWaits(database, 1);
    const skipped = saveAttemptOutcome(database, {
      ...row,
      position: 1,
      outcome: 'over_row_limit',
    });
    await waitForLockWaits(database, 2);
    return { results: Promise.all([sent, skipped]) };
  });

  expect(await pending.results).toEqual([{ kind: 'send', lookupId }, false]);
  expect(await listAttempts(database, row)).toMatchObject([
    { attempt: { lookupId, outcome: null }, lookup: { status: 'in_progress' } },
  ]);
});

test('an outcome never contradicts how the step was tried', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(0), pass: 1 };
  await run.send(0, { position: 1 });
  expect(
    await saveAttemptOutcome(database, { ...row, position: 2, outcome: 'over_row_limit' }),
  ).toBe(true);
  const before = await listAttempts(database, row);
  expect(before.map(({ attempt }) => attempt)).toMatchObject([
    { position: 1, outcome: null },
    { position: 2, lookupId: null, outcome: 'over_row_limit' },
  ]);

  expect(
    await saveAttemptOutcome(database, { ...row, position: 1, outcome: 'missing_input' }),
  ).toBe(false);
  expect(await saveAttemptOutcome(database, { ...row, position: 2, outcome: 'accepted' })).toBe(
    false,
  );
  expect(await listAttempts(database, row)).toEqual(before);
});

test('sends a step that was skipped while its lookup waited', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(0), pass: 1 };
  const lookupId = await run.send(0);
  await run.release(0, lookupId);
  await saveAttemptOutcome(database, { ...row, position: 1, outcome: 'over_row_limit' });

  expect(await run.reserve(0)).toEqual({ kind: 'send', lookupId });

  expect(await listAttempts(database, row)).toMatchObject([
    { attempt: { lookupId, reused: false, outcome: null }, lookup: { status: 'in_progress' } },
  ]);
  expect(await readMoney(database, run)).toMatchObject({ reservedMicros: 7000, spentMicros: 0 });
});

test('sends a step that was skipped before it had a lookup', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(0), pass: 1 };
  const skipped = { position: 1, outcome: 'missing_input', reason: 'domain' } as const;
  await saveAttemptOutcome(database, { ...row, ...skipped });

  const lookupId = await run.send(0);

  expect(await listAttempts(database, row)).toMatchObject([
    { attempt: { lookupId, reused: false, outcome: null, reason: null } },
  ]);
});

test('a skipped step reuses an answer another row bought', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(1), pass: 1 };
  const request = { inputHash: 'shared' };
  await saveAttemptOutcome(database, { ...row, position: 1, outcome: 'over_row_limit' });
  const lookupId = await run.send(0, request);
  await run.settle(0, lookupId);

  expect(await run.reserve(1, request)).toEqual({ kind: 'closed', lookupId });

  expect(await listAttempts(database, row)).toMatchObject([
    { attempt: { lookupId, reused: true, outcome: null } },
  ]);
  expect(await readMoney(database, run)).toMatchObject({ reservedMicros: 0, spentMicros: 7000 });
});

test('sends a skipped step that fits after an earlier cost was corrected', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: run.rowIdAt(0), pass: 1 };
  const second = { position: 2, endpointId: 'other' };
  const firstId = await run.send(0);
  await run.settle(0, firstId, { status: 'unknown', failureReason: 'timeout' });
  await saveAttemptOutcome(database, { ...row, position: 2, outcome: 'over_row_limit' });
  const answer = { status: 'not_found', costMicros: 0 } as const;
  expect(await recoverLookup(database, { workspaceId, runId, lookupId: firstId, answer })).toBe(
    true,
  );

  const secondId = await run.send(0, second);

  expect(await listAttempts(database, row)).toMatchObject([
    { attempt: { position: 1, lookupId: firstId } },
    { attempt: { position: 2, lookupId: secondId, outcome: null } },
  ]);
  expect(await readMoney(database, run)).toMatchObject({ reservedMicros: 7000, spentMicros: 0 });
});
