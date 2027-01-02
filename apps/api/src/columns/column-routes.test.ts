import { claimDataSource, findRun } from '@swift-wing/database';
import {
  createdColumnSchema,
  enrichmentOptionsSchema,
  listHeadSchema,
  runEstimateSchema,
  startedRunSchema,
  storeFields,
} from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { noGroups, openAreaServer } from '../../tests/open-area-server.ts';

const {
  createEnrichedList,
  createList,
  createWorkspace,
  database,
  isEnrichmentAvailable,
  send,
  signalWithStart,
} = await openAreaServer();
const everything = { selection: { kind: 'all' }, include: noGroups };

test('offers what is not looked up yet, with its highest price', async () => {
  const list = await createEnrichedList();

  const { body } = await list.send('GET', `${list.url}/enrichment-options`);

  expect(enrichmentOptionsSchema.parse(body).options).toEqual([
    {
      output: 'work_email',
      isTaken: true,
      maximumMicros: 19_724,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['name', 'company'],
    },
    {
      output: 'phone_number',
      isTaken: false,
      maximumMicros: 24_084,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['name', 'company'],
    },
    {
      output: 'company_domain',
      isTaken: false,
      maximumMicros: 900,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['company'],
    },
    {
      output: 'job_title',
      isTaken: false,
      maximumMicros: 4550,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['name', 'company'],
    },
    {
      output: 'personal_email',
      isTaken: false,
      maximumMicros: 66_650,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['linkedin_url'],
    },
    ...storeFields.map((output) => ({
      ...{ output, isTaken: false, maximumMicros: 0, withoutAnswerMicros: 0 },
      ...{ leftOutCount: 0, inputs: ['domain'] },
    })),
    ...(
      [
        ['industry', 740, 740, 0],
        ['company_size', 740, 740, 0],
        ['founder_name', 11_950, 11_950, 0],
        ['founder_linkedin', 11_950, 11_950, 0],
        ['instagram_followers', 940, 0, 0],
        ['tiktok_followers', 950, 0, 0],
        ['google_rating', 2280, 2280, 0],
        ['meta_ads', 1450, 1450, 0],
        ['monthly_visits', 13_330, 13_330, 0],
        ['team_tools', 5880, 5880, 0],
      ] as const
    ).map(([output, maximumMicros, withoutAnswerMicros, leftOutCount]) => ({
      ...{ output, isTaken: false, maximumMicros, withoutAnswerMicros },
      ...{ leftOutCount, inputs: ['domain'] },
    })),
  ]);
});

test('adds a column once and explains every refusal', async () => {
  const list = await createEnrichedList();
  const other = await createList();
  const add = (output: string, inputs: object) =>
    list.send('POST', `${list.url}/enrichment-columns`, { output, inputs });

  const taken = await add('work_email', {
    name: list.nameColumnId,
    company: list.companyColumnId,
  });
  const foreign = await add('job_title', {
    name: other.nameColumnId,
    company: other.companyColumnId,
  });
  const nameless = await add('job_title', { company: list.companyColumnId });

  expect(taken).toMatchObject({
    status: 409,
    body: { code: 'output_taken', error: 'Work email was just added by somebody else.' },
  });
  expect(foreign).toMatchObject({ status: 400, body: { code: 'input_not_found' } });
  expect(nameless).toMatchObject({ status: 400, body: { code: 'input_not_found' } });
});

test('adds a store column with the website, runs it for free and offers it no more', async () => {
  const list = await createEnrichedList();
  const add = (inputs: object) =>
    list.send('POST', `${list.url}/enrichment-columns`, { output: 'whatsapp', inputs });

  expect(await add({ company: list.companyColumnId })).toMatchObject({
    status: 400,
    body: { code: 'input_not_found' },
  });
  const added = await add({ domain: list.companyColumnId });
  expect(added.status).toBe(201);
  expect(await add({ domain: list.companyColumnId })).toMatchObject({
    status: 409,
    body: { error: 'WhatsApp was just added by somebody else.' },
  });

  const { columnId } = createdColumnSchema.parse(added.body);
  const columnUrl = `${list.url}/columns/${columnId}`;
  const estimated = await list.send('POST', `${columnUrl}/estimate`, everything);
  expect(estimated.body).toMatchObject({ runCount: 3, perLeadMicros: 0, mostMicros: 0 });
  const started = await list.send('POST', `${columnUrl}/runs`, {
    ...everything,
    limitMicros: null,
  });
  expect(started.status).toBe(201);
  const { body } = await list.send('GET', `${list.url}/enrichment-options`);
  expect(
    enrichmentOptionsSchema.parse(body).options.find(({ output }) => output === 'whatsapp'),
  ).toMatchObject({ isTaken: true });
});

test('renames and deletes columns', async () => {
  const list = await createEnrichedList();
  const run = await list.startRun();
  const companyUrl = `${list.url}/columns/${list.companyColumnId}`;

  expect(await list.send('PATCH', list.columnUrl, { name: ' Mail ' })).toMatchObject({
    status: 200,
    body: { name: 'Mail' },
  });
  expect(await list.send('PATCH', list.columnUrl, { name: 'company' })).toMatchObject({
    status: 409,
    body: { code: 'name_taken' },
  });
  expect(await list.send('DELETE', companyUrl)).toMatchObject({
    status: 409,
    body: { code: 'column_in_use', error: 'Company is used to look up Mail. Delete Mail first.' },
  });
  signalWithStart.mockClear();
  expect(await list.send('DELETE', list.columnUrl)).toMatchObject({
    ...{ status: 200, body: { deletedDateCount: 0 } },
  });
  expect((await list.send('DELETE', list.columnUrl)).status).toBe(404);
  expect((await findRun(database, run))?.run.status).toBe('ending');
  expect(signalWithStart).toHaveBeenCalledTimes(1);
  expect((await list.send('DELETE', companyUrl)).status).toBe(200);
});

test('estimates, starts and signals a run', async () => {
  const list = await createEnrichedList();

  const estimated = await list.send('POST', `${list.columnUrl}/estimate`, everything);
  signalWithStart.mockClear();
  const started = await list.send('POST', `${list.columnUrl}/runs`, {
    ...everything,
    limitMicros: 200_000,
  });

  expect(runEstimateSchema.parse(estimated.body)).toEqual({
    scopeCount: 3,
    runCount: 3,
    heldCount: 0,
    counts: { failed: 0, notFound: 0, found: 0, typed: 0 },
    perLeadMicros: 19_724,
    withoutAnswerMicros: 0,
    mostMicros: 59_172,
    defaultLimitMicros: 500_000,
    usage: { spentMicros: 0, allowanceMicros: null },
  });
  expect(started.status).toBe(201);
  const { runId } = startedRunSchema.parse(started.body);
  expect(signalWithStart.mock.calls).toMatchObject([
    ['enrichmentRun', { workflowId: `enrichment-run-${runId}` }],
  ]);
  const head = listHeadSchema.parse((await list.send('GET', list.url)).body);
  expect(head.runBar).toMatchObject({ leadCount: 3, doneCount: 0, runs: [{ id: runId }] });
});

test('explains why a run does not start', async () => {
  const list = await createEnrichedList();
  const start = (body: object = {}) =>
    list.send('POST', `${list.columnUrl}/runs`, { ...everything, limitMicros: 100_000, ...body });

  expect(await start({ limitMicros: null })).toMatchObject({ status: 400 });
  expect(await start({ limitMicros: 999 })).toMatchObject({ status: 400 });
  isEnrichmentAvailable.mockResolvedValueOnce(false);
  expect(await start()).toMatchObject({
    status: 503,
    body: {
      code: 'enrichment_unavailable',
      error: 'Enrichment is not running on this server.',
    },
  });
  expect((await start()).status).toBe(201);
  expect(await start()).toMatchObject({
    status: 409,
    body: { code: 'no_rows', error: 'Every lead here already has an answer or is in a run.' },
  });
});

test('starts nothing while lookups are off', async () => {
  const list = await createEnrichedList();
  await claimDataSource(database, { mode: 'off', at: new Date() });

  const responses = [
    await list.send('POST', `${list.columnUrl}/estimate`, everything),
    await list.send('POST', `${list.columnUrl}/runs`, { ...everything, limitMicros: 1000 }),
  ];
  await claimDataSource(database, { mode: 'sample', at: new Date() });

  for (const response of responses) {
    expect(response).toMatchObject({ status: 503, body: { code: 'lookups_not_set_up' } });
  }
});

test('hides columns from everyone else', async () => {
  const list = await createEnrichedList();
  const stranger = await createWorkspace();
  const inputs = { name: list.nameColumnId, company: list.companyColumnId };

  const responses = await Promise.all([
    send(stranger, 'GET', `${list.url}/enrichment-options`),
    send(stranger, 'POST', `${list.url}/enrichment-columns`, { output: 'job_title', inputs }),
    send(stranger, 'PATCH', list.columnUrl, { name: 'Mine' }),
    send(stranger, 'DELETE', list.columnUrl),
    send(stranger, 'POST', `${list.columnUrl}/estimate`, everything),
    send(stranger, 'POST', `${list.columnUrl}/runs`, { ...everything, limitMicros: 1000 }),
    list.send('POST', `${list.url}/columns/${list.nameColumnId}/estimate`, everything),
  ]);

  expect(responses.map(({ status }) => status)).toEqual(responses.map(() => 404));
});
