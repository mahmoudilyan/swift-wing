import { randomUUID } from 'node:crypto';
import { addAudienceMember, addToDoNotContact } from '@swift-wing/database';
import { estimateSchema, leadKeys } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace } from '../../tests/open-ads-api.ts';

const { database, logLines, openWorkspace, query } = await openAdsApi();

const how = 'Tick box in our plugin';
const agreed = { agreed_to_ads_on: '2026-04-03', ads_agreement: how };
const ada = { name: 'Ada Lovelace', company: 'Engines', work_email: 'ada@engines.example' };
const grace = { work_email: 'grace@compilers.example', country: 'Germany' };
const match = { name: true, email: true, phone: true };
const idSchema = z.object({ id: z.uuid() });

function ask(send: AdsWorkspace['send'], listId: string, change: object = {}) {
  return send('POST', '/audiences/estimate', { listId, platforms: ['meta'], match, ...change });
}

async function estimate(send: AdsWorkspace['send'], listId: string, change: object = {}) {
  const { platforms, ...counts } = estimateSchema.parse((await ask(send, listId, change)).body);
  const [meta] = platforms;
  return {
    ...counts,
    upTo: meta?.upTo,
    nobodyBecause: meta?.nobodyBecause,
    leftOut: meta?.leftOut.map(({ country, reason, count }) => [country, reason, count]),
  };
}

async function createAudience({ connect, send }: AdsWorkspace, listId: string) {
  await connect('meta');
  const { body } = await send('POST', '/audiences', {
    requestId: randomUUID(),
    listId,
    name: 'Buyers',
    platforms: ['meta'],
    match: { name: false, email: true, phone: false },
    ticks: { usNotice: true },
  });
  return idSchema.parse(body).id;
}

test('says for each platform who is left out, by country and reason', async () => {
  const { createList, send, workspaceId } = await openWorkspace();
  const listId = await createList([
    { ...ada, phone: '+1 212 736 5000' },
    { work_email: 'lovelace@home.example', phone: '(212) 736-5000' },
    grace,
    { ...grace, work_email: 'cleo@compilers.example', ...agreed },
    { work_email: 'noor@shop.example', country: 'السعودية' },
    { work_email: 'sami@shop.example', country: 'Saudi Arabia', ...agreed },
    { work_email: 'lost@shop.example', country: 'call Ada' },
    { name: 'Nobody' },
    { work_email: 'alan@bletchley.example' },
  ]);
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: leadKeys({ work_email: 'alan@bletchley.example' }),
  });

  const counted = await estimate(send, listId);

  expect(counted).toMatchObject({ leadCount: 9, upTo: 2, nobodyBecause: null });
  expect(counted.leftOut).toEqual([
    ['SA', 'closed', 2],
    ['US', 'do_not_contact', 1],
    ['DE', 'no_agreement', 1],
    [null, 'no_agreement', 1],
    ['US', 'no_details', 1],
    ['US', 'same_person', 1],
  ]);
});

test('names nobody in the answer or in the log', async () => {
  const { createList, send } = await openWorkspace();
  const people = [
    { ...ada, phone: '+1 212 736 5000' },
    { ...grace, country: 'call Ada Lovelace' },
  ];
  const listId = await createList(people);

  const answer = JSON.stringify((await ask(send, listId)).body) + logLines.join('\n');

  for (const secret of [ada.name, ada.work_email, '736 5000', '2127365000', grace.work_email]) {
    expect(answer).not.toContain(secret);
  }
});

test('takes the countries of the company from the form until they are stored', async () => {
  const { createList, saveCountries, send } = await openWorkspace(undefined, {
    companyCountries: [],
  });
  const listId = await createList([ada]);
  const count = async (companyCountries?: string[]) => {
    const { leftOut, upTo } = await estimate(send, listId, { companyCountries });
    return [upTo, leftOut];
  };

  expect((await ask(send, listId)).body).toMatchObject({ leadCount: 1, platforms: [] });
  expect(await count(['us'])).toEqual([1, []]);
  expect(await count(['US', 'EG'])).toEqual([0, [['US', 'closed', 1]]]);
  await saveCountries(['US', 'DE']);
  expect(await count(['US'])).toEqual([0, [['US', 'no_agreement', 1]]]);
  await saveCountries(['US']);
  expect(await count(['EG'])).toEqual([1, []]);
  expect((await ask(send, listId, { companyCountries: ['XX'] })).status).toBe(400);
  expect((await ask(send, listId, { companyCountries: [] })).status).toBe(400);
});

test('counts the leads a workflow added to the audience too, by the same rule', async () => {
  const workspace = await openWorkspace();
  const { createList, send, workspaceId } = workspace;
  const listId = await createList([ada]);
  const audienceId = await createAudience(workspace, listId);
  const otherId = await createList(
    [{ work_email: 'tom@kestrel.example' }, grace, { ...ada, country: 'Egypt' }],
    'Others',
  );
  const added = await query<{ id: string }>(
    'select id from sheet_rows where sheet_id = $1 order by position',
    [otherId],
  );
  const add = (rowId = '') =>
    database.transaction((transaction) =>
      addAudienceMember(transaction, { workspaceId, audienceId, rowId, workflowId: randomUUID() }),
    );
  await add(added[0]?.id);
  await add(added[1]?.id);

  expect(await estimate(send, listId)).toMatchObject({ leadCount: 1, upTo: 1, leftOut: [] });
  expect(await estimate(send, listId, { audienceId })).toMatchObject({
    leadCount: 3,
    upTo: 2,
    leftOut: [['DE', 'no_agreement', 1]],
  });
  await add(added[2]?.id);
  expect(await estimate(send, listId, { audienceId })).toMatchObject({
    upTo: 1,
    leftOut: [
      ['EG', 'closed', 2],
      ['DE', 'no_agreement', 1],
    ],
  });
});

test('never tells that an audience of another workspace exists', async () => {
  const owner = await openWorkspace();
  const audienceId = await createAudience(owner, await owner.createList([ada]));
  const { createList, send } = await openWorkspace();
  const listId = await createList([ada]);

  const foreign = await ask(send, listId, { audienceId });
  const missing = await ask(send, listId, { audienceId: randomUUID() });

  expect([foreign.status, missing.status]).toEqual([404, 404]);
  expect(foreign.body).toEqual(missing.body);
  expect(foreign.body).toMatchObject({ error: 'This audience does not exist.' });
  await query('update audiences set deleted_at = now() where id = $1', [audienceId]);
  const ownListId = await owner.createList([ada], 'Later');
  expect((await ask(owner.send, ownListId, { audienceId })).status).toBe(404);
});

test('says which details are missing when nobody can be matched', async () => {
  const { createList, send } = await openWorkspace();
  const nameless = await createList([{ company: 'Engines' }]);
  const closed = await createList([{ ...ada, country: 'Egypt' }], 'Closed');
  const read = async (listId: string, ways: object) => {
    const { body } = await ask(send, listId, {
      platforms: ['linkedin', 'meta', 'google_ads'],
      match: { name: false, email: false, phone: false, ...ways },
    });
    return estimateSchema.parse(body).platforms.map(({ nobodyBecause }) => nobodyBecause);
  };

  expect(await read(nameless, match)).toEqual([
    'no_emails',
    'no_emails_or_phones',
    'no_emails_or_phones',
  ]);
  expect(await read(nameless, { name: true, phone: true })).toEqual([
    'no_names',
    'no_phones',
    'no_phones',
  ]);
  expect(await read(nameless, { email: true })).toEqual(['no_emails', 'no_emails', 'no_emails']);
  expect(await read(closed, match)).toEqual([null, null, null]);
});

test('gives no missing detail as the reason when everybody is on do not contact', async () => {
  const { createList, send, workspaceId } = await openWorkspace();
  const emails = ['a@x.example', 'b@x.example'];
  const blocked = await createList(emails.map((email) => ({ work_email: email })));
  for (const email of emails) {
    await addToDoNotContact(database, { workspaceId, leadKeys: leadKeys({ work_email: email }) });
  }
  expect(await estimate(send, blocked)).toMatchObject({
    upTo: 0,
    nobodyBecause: null,
    leftOut: [['US', 'do_not_contact', 2]],
  });
});

test('gives no missing name as the reason when the leads have names that may not be used', async () => {
  const { createList, send } = await openWorkspace(undefined, { companyCountries: ['DE'] });
  const dated = await createList([{ ...ada, ...agreed, country: 'Germany' }]);
  const { body } = await ask(send, dated, {
    platforms: ['linkedin'],
    match: { name: true, email: false, phone: false },
  });
  expect(estimateSchema.parse(body)).toMatchObject({
    withNameAndCompany: 1,
    platforms: [
      {
        upTo: 0,
        nobodyBecause: null,
        leftOut: [{ country: 'DE', reason: 'no_details', count: 1 }],
      },
    ],
  });
});

test('says when Swiftwing found every detail', async () => {
  const { createList, send } = await openWorkspace();
  const listId = await createList([{ work_email: ada.work_email }]);
  await query(
    `update sheet_rows set origins = (select jsonb_build_object(key::text, 'finder')
       from sheet_columns where sheet_id = $1 and field = 'work_email') where sheet_id = $1`,
    [listId],
  );
  expect(await estimate(send, listId)).toMatchObject({
    upTo: 0,
    nobodyBecause: 'found_details',
    leftOut: [['US', 'found_details', 1]],
  });
});
