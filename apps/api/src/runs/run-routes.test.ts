import {
  beginRun,
  changeRunStatus,
  recordSend,
  requeueRow,
  reserveLookup,
  saveAttemptOutcome,
  saveCellResult,
  settleLookup,
  takeRows,
} from '@swift-wing/database';
import type { RunReference, RunStatusChange } from '@swift-wing/database';
import { runPageSchema, runRecordSchema, startedRunSchema } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openAreaServer } from '../../tests/open-area-server.ts';

const { createEnrichedList, createWorkspace, database, send, signalWithStart } =
  await openAreaServer();

type EnrichedList = Awaited<ReturnType<typeof createEnrichedList>>;

async function startRunning(limitMicros?: number) {
  const list = await createEnrichedList();
  const run = await list.startRun(limitMicros);
  await beginRun(database, run);
  signalWithStart.mockClear();
  const act = (action: string, body?: object) =>
    list.send('POST', `/runs/${run.runId}/${action}`, body);
  return { list, run, act };
}

function change(run: RunReference, to: Pick<RunStatusChange, 'to' | 'from' | 'revision'>) {
  const { from, revision } = to;
  return to.to === 'paused'
    ? changeRunStatus(database, {
        ...run,
        from,
        revision,
        to: 'paused',
        pauseReason: 'spending_limit',
      })
    : changeRunStatus(database, { ...run, from, revision, to: to.to });
}

async function failFirstLead(list: EnrichedList, run: RunReference) {
  await takeRows(database, { ...run, openRowIds: [], limit: 25, at: new Date() });
  const [rowId = '', ...others] = list.rowIds;
  await saveAttemptOutcome(database, {
    ...run,
    rowId,
    pass: 1,
    position: 1,
    outcome: 'missing_input',
  });
  await saveCellResult(database, { ...run, rowId, result: { status: 'error' } });
  for (const other of others) {
    await requeueRow(database, { ...run, rowId: other, neededMicros: null });
  }
}

test('pauses, resumes and ends a run, and a second click changes nothing', async () => {
  const { act, run } = await startRunning();

  const paused = await Promise.all([act('pause'), act('pause')]);
  expect(paused.map(({ status }) => status)).toEqual([200, 200]);
  expect(runRecordSchema.parse(paused[0].body)).toMatchObject({ status: 'stopping', revision: 2 });
  expect(await act('resume')).toMatchObject({
    status: 409,
    body: { code: 'run_changed', error: 'The run changed a moment ago. Try again.' },
  });

  await change(run, { from: 'stopping', revision: 2, to: 'stopped' });
  const resumed = await Promise.all([act('resume'), act('resume')]);
  expect(resumed.map(({ status }) => status)).toEqual([200, 200]);
  expect(await act('resume')).toMatchObject({ body: { status: 'starting', revision: 4 } });

  expect(await act('end')).toMatchObject({ status: 200, body: { status: 'ending' } });
  expect(await act('end')).toMatchObject({ status: 200, body: { status: 'ending' } });
  expect(await act('pause')).toMatchObject({ status: 200, body: { status: 'ending' } });
  expect(signalWithStart.mock.calls.length).toBeGreaterThanOrEqual(7);
});

test('answers a click also when Temporal is away', async () => {
  const { act } = await startRunning();
  signalWithStart.mockResolvedValueOnce(false);

  expect(await act('pause')).toMatchObject({ status: 200, body: { status: 'stopping' } });
});

test('raises the limit of a paused run', async () => {
  const { act, run } = await startRunning(200_000);
  expect(await act('raise-limit', { limitMicros: 300_000 })).toMatchObject({ status: 409 });
  await change(run, { from: 'running', revision: 1, to: 'paused' });

  expect(await act('raise-limit', { limitMicros: 200_000 })).toMatchObject({
    status: 400,
    body: { code: 'limit_too_low', error: 'Enter more than 200 credits.' },
  });
  const raised = await Promise.all([
    act('raise-limit', { limitMicros: 300_000 }),
    act('raise-limit', { limitMicros: 300_000 }),
  ]);
  expect(raised.map(({ status }) => status)).toEqual([200, 200]);
  expect(raised[0].body).toMatchObject({ status: 'starting', limitMicros: 300_000, revision: 3 });
});

test('retries failed cells of a run and of one lead', async () => {
  const { act, list, run } = await startRunning();
  await failFirstLead(list, run);
  const cell = `${list.rowUrl(0)}/cells/${list.columnId}/retry`;

  const retried = await list.send('POST', cell, { acceptRepeatCharge: false });
  expect(startedRunSchema.parse(retried.body)).toEqual({ runId: run.runId });
  expect(await act('retry', { acceptRepeatCharge: false })).toMatchObject({
    status: 200,
    body: { status: 'running', failed: 0, revision: 2 },
  });
  const untouched = `${list.rowUrl(1)}/cells/${list.nameColumnId}/retry`;
  expect((await list.send('POST', untouched, { acceptRepeatCharge: false })).status).toBe(404);
});

test('retries the leads of an ended run in a new one', async () => {
  const { act, list, run } = await startRunning();
  await failFirstLead(list, run);
  await change(run, { from: 'running', revision: 1, to: 'ending' });
  expect(await act('retry', { acceptRepeatCharge: false })).toMatchObject({
    status: 409,
    body: { code: 'run_stopping', error: 'The run is stopping. Try again in a moment.' },
  });
  await change(run, { from: 'ending', revision: 2, to: 'ended' });

  const retried = await act('retry', { acceptRepeatCharge: false });

  const started = runRecordSchema.parse(retried.body);
  expect(started.id).not.toBe(run.runId);
  expect(started).toMatchObject({ status: 'starting', leadCount: 1, limitMicros: 500_000 });
});

test('asks before a lookup that may have been charged is sent again', async () => {
  const { act, list, run } = await startRunning();
  const at = new Date();
  await takeRows(database, { ...run, openRowIds: [], limit: 25, at });
  const row = { ...run, rowId: list.rowIds[0] ?? '' };
  const reserved = await reserveLookup(database, {
    ...row,
    pass: 1,
    position: 1,
    endpointId: 'crawl4ai.people.email.find',
    inputHash: 'hash',
    priceMicros: 990,
    tokenFingerprint: 'fingerprint',
    at,
  });
  if (!('lookupId' in reserved)) {
    throw new Error(`The lookup was not reserved: ${reserved.kind}`);
  }
  const { lookupId } = reserved;
  await recordSend(database, { ...row, lookupId, at, tokenFingerprint: 'fingerprint' });
  await settleLookup(database, {
    ...row,
    lookupId,
    answer: { status: 'unknown', failureReason: 'timed_out' },
  });
  await saveCellResult(database, { ...row, result: { status: 'error' } });

  const asked = await act('retry', { acceptRepeatCharge: false });
  const accepted = await act('retry', { acceptRepeatCharge: true });

  expect(asked).toMatchObject({
    status: 409,
    body: {
      code: 'may_charge_again',
      count: 1,
      error: 'Some of these lookups may already have been charged.',
    },
  });
  expect(asked.text).not.toContain('crawl4ai');
  expect(accepted).toMatchObject({ status: 200, body: { failed: 0 } });
});

test('shows the history of a workspace to nobody else', async () => {
  const { act, list, run } = await startRunning();
  const stranger = await createWorkspace();
  const url = `/runs/${run.runId}`;

  const mine = runPageSchema.parse((await list.send('GET', '/runs')).body);
  expect(mine).toMatchObject({ runCount: 1, runs: [{ id: run.runId, sheetId: list.sheetId }] });
  expect((await list.send('GET', url)).status).toBe(200);
  expect(await send(stranger, 'GET', '/runs')).toMatchObject({ body: { runs: [], runCount: 0 } });
  const accept = { acceptRepeatCharge: true };
  const refused = await Promise.all([
    send(stranger, 'GET', url),
    send(stranger, 'POST', `${url}/pause`),
    send(stranger, 'POST', `${url}/resume`),
    send(stranger, 'POST', `${url}/end`),
    send(stranger, 'POST', `${url}/raise-limit`, { limitMicros: 5000 }),
    send(stranger, 'POST', `${url}/retry`, accept),
    send(stranger, 'POST', `${list.rowUrl(0)}/cells/${list.columnId}/retry`, accept),
    list.send('GET', '/runs/not-an-id'),
  ]);
  expect(refused.map(({ status }) => status)).toEqual(refused.map(() => 404));
  expect(refused[0].body).toEqual({ error: 'This run does not exist.' });
  expect((await act('pause')).status).toBe(200);
});
