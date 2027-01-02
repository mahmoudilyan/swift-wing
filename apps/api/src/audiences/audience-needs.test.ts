import { createHash, randomUUID } from 'node:crypto';
import { addAudienceMember } from '@swift-wing/database';
import {
  audienceDetailSchema,
  createdSchema,
  estimateSchema,
  importResultSchema,
} from '@swift-wing/shared';
import type { AdPlatform, TickNeeds } from '@swift-wing/shared';
import { areas, collectActivities } from '@swift-wing/workflows';
import { MockActivityEnvironment } from '@temporalio/testing';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { answer, company, date, name } from '../../tests/import-agreement-file.ts';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace, ApiLead } from '../../tests/open-ads-api.ts';
import { createImportForm } from '../../tests/open-list-api.ts';

const { access, database, environment, logLines, openWorkspace, query } = await openAdsApi();
const email = { index: 4, target: { kind: 'field', field: 'work_email' } } as const;
const country = { index: 5, target: { kind: 'field', field: 'country' } } as const;
const byEmail = { name: false, email: true, phone: false };
const plugin = 'Tick box in our plugin, https://shop.example/terms';
const at = (person: string) => `${person}@shop.example`;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const german = { country: 'Germany', agreed_to_ads_on: '2026-04-03', ads_agreement: plugin };

const { audiences: activities } = collectActivities(areas, {
  ...{ database, dataSource: { mode: 'off' }, environment, signalDailyLimitMicros: 0 },
  checkSite: () => Promise.reject(new Error('No website may be read')),
  readCareers: () => Promise.reject(new Error('No website may be read')),
  ...{ log: () => undefined, now: access.now, signalWithStart: () => Promise.resolve(true) },
});
const counted = {
  platform: 'meta',
  leftOut: 0,
  kept: 0,
  otherAnswers: 0,
  otherKept: 0,
  asks: null,
};
const startSchema = z.object({ status: z.literal('sync'), syncId: z.string() });
const plannedSchema = z.object({ status: z.literal('planned') });

function runActivity(called: string, input: unknown) {
  const activity = activities[called];
  if (activity === undefined) {
    throw new Error(`There is no activity ${called}`);
  }
  return new MockActivityEnvironment().run(async (): Promise<unknown> => {
    const answered: unknown = await Reflect.apply(activity, undefined, [input]);
    return answered;
  });
}

type Shown = { listId: string | null; platforms: AdPlatform[]; match?: typeof byEmail };

async function readEstimate(
  { send }: AdsWorkspace,
  { match = byEmail, ...shown }: Shown,
  id?: string,
) {
  const request = { ...shown, match, ...(id === undefined ? {} : { audienceId: id }) };
  const { body } = await send('POST', '/audiences/estimate', request);
  return estimateSchema.parse(body);
}

async function readNeeds(workspace: AdsWorkspace, shown: Shown, id?: string) {
  return (await readEstimate(workspace, shown, id)).needs;
}

function tickEverything({ answers, hasGooglePeople, hasUsPeople }: TickNeeds) {
  return {
    answers: answers.map(({ how }) => how),
    ...{ usNotice: hasUsPeople, google: hasGooglePeople },
  };
}

async function openAudience(workspace: AdsWorkspace, { match = byEmail, ...shown }: Shown) {
  for (const platform of shown.platforms) {
    await workspace.connect(platform);
  }
  const input = { ...shown, match, name: 'Buyers' };
  const { body } = await workspace.send('POST', '/audiences', {
    ...input,
    requestId: randomUUID(),
  });
  const { id } = createdSchema.parse(body);
  const readTargets = () =>
    query<{ id: string; platform: AdPlatform; left_out: { reason: string }[] }>(
      'select id, platform, left_out from audience_targets where audience_id = $1 order by platform',
      [id],
    );
  return {
    id,
    save: async (change: object) => {
      const saved = await workspace.send('POST', `/audiences/${id}/settings`, {
        ...input,
        ...change,
      });
      expect(saved.status).toBe(204);
    },
    plan: async () => {
      for (const target of await readTargets()) {
        const { syncId } = startSchema.parse(await runActivity('beginAudienceSync', target.id));
        plannedSchema.parse(await runActivity('planAudienceSync', { targetId: target.id, syncId }));
      }
    },
    planned: async () => {
      const members = await query<{ identifiers: string[] }>(
        `select identifiers from audience_members where state = 'pending_add' and target_id in
           (select id from audience_targets where audience_id = $1)`,
        [id],
      );
      return members.flatMap(({ identifiers }) => identifiers).toSorted();
    },
    reasons: async () =>
      (await readTargets()).map(({ left_out: groups }) => groups.map(({ reason }) => reason)),
    unconfirmed: async () =>
      audienceDetailSchema.parse((await workspace.send('GET', `/audiences/${id}`)).body)
        .unconfirmed,
  };
}

test('an answer in an imported file is asked for, ticked, stored, and then its people are planned', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Agreed on,How,Email,Country',
    `Ada,Acme,,,${at('ada')},United States`,
    `Bob,Birch,2026-04-13,"${plugin}",${at('bob')},Germany`,
    `Cleo,Cedar,2026-04-13,On paper ,${at('cleo')},Germany`,
    `Dan,Dune,,,${at('dan')},Germany`,
    `Eve,Elm,2026-04-13,"${plugin}",${at('eve')},Germany`,
  ];
  const form = createImportForm(lines.join('\n'), {
    ...{ requestId: randomUUID(), name: 'Shops' },
    columns: [name, company, date(2), answer(3), email, country],
    agreement: { purpose: 'ads', order: 'day_first', how: null, ignored: [] },
  });
  const imported = await workspace.send('POST', '/imports', form);
  expect(imported).toMatchObject({ status: 201 });
  const { id: importId } = createdSchema.parse(imported.body);
  const { body } = await workspace.send('GET', `/imports/${importId}`);
  const { listId } = importResultSchema.parse(body);
  const shown: Shown = { listId, platforms: ['meta'] };
  const audience = await openAudience(workspace, shown);

  await audience.plan();
  expect(await audience.planned()).toEqual([]);
  expect(await audience.unconfirmed()).toEqual([{ ...counted, leftOut: 4 }]);

  const needs = await readNeeds(workspace, shown, audience.id);
  expect(needs).toMatchObject({
    answers: [
      { how: plugin, count: 2 },
      { how: 'On paper', count: 1 },
    ],
    ...{ hasUsPeople: true, hasGooglePeople: false },
  });
  await audience.save({ ticks: tickEverything(needs) });
  expect(await audience.unconfirmed()).toEqual([]);
  await audience.plan();

  expect(await audience.planned()).toEqual(
    ['ada', 'bob', 'cleo', 'eve'].map(at).map(hash).toSorted(),
  );
  expect(await audience.reasons()).toEqual([['no_agreement']]);
  expect(logLines.join('')).not.toContain('Tick box');
});

const mixed: ApiLead[] = [
  { work_email: at('ada'), name: 'Ada Lovelace', company: 'Acme', phone: '+12127365000' },
  { ...german, work_email: at('bob'), name: 'Bob', company: 'Birch' },
  { ...german, work_email: at('bob'), ads_agreement: `${plugin} ` },
  { ...german, work_email: at('bob') },
  { ...german, phone: '+4930901820', ads_agreement: 'By phone' },
  { ...german, name: 'Cleo', company: 'Cedar', ads_agreement: 'Names only' },
  { country: 'Germany', work_email: at('dan') },
  { agreed_to_ads_on: '2026-04-03', ads_agreement: 'On paper', work_email: at('eve') },
  {
    country: 'Egypt',
    agreed_to_ads_on: '2026-04-03',
    ads_agreement: 'Closed',
    work_email: at('f'),
  },
  { ...german, work_email: at('gus'), ads_agreement: 'a'.repeat(300) },
];
const everyWay = { name: true, email: true, phone: true };
const nameOnly = { name: true, email: false, phone: false };
const choices: [AdPlatform[], typeof byEmail][] = [
  [['linkedin', 'meta', 'google_ads'], everyWay],
  [['meta', 'google_ads'], byEmail],
  [['google_ads'], { ...byEmail, email: false, phone: true }],
  [['linkedin'], nameOnly],
];

test.each(choices)(
  'after every tick that was shown nobody is left out for a tick at %o with %o',
  async (platforms, match) => {
    const workspace = await openWorkspace();
    const shown = { listId: await workspace.createList(mixed), platforms, match };
    const audience = await openAudience(workspace, shown);
    const needs = await readNeeds(workspace, shown, audience.id);
    expect(needs.otherAnswers).toBe(0);
    expect(needs.answers.map(({ how }) => how)).not.toContain('Closed');

    await audience.plan();
    for (const reasons of await audience.reasons()) {
      expect(reasons).toContain('not_confirmed');
    }
    await audience.save({ ticks: tickEverything(needs) });
    await audience.plan();

    for (const reasons of await audience.reasons()) {
      expect(reasons).not.toContain('not_confirmed');
    }
    const after = await readNeeds(workspace, shown, audience.id);
    for (const { waiting } of [after.agreement, after.usNotice, after.google]) {
      expect(waiting).toBe(0);
    }
  },
);

test('only the answers that were shown are confirmed when the list changes meanwhile', async () => {
  const workspace = await openWorkspace();
  const listId = await workspace.createList([{ ...german, work_email: at('bob') }]);
  const shown: Shown = { listId, platforms: ['meta'] };
  const audience = await openAudience(workspace, shown);
  const needs = await readNeeds(workspace, shown, audience.id);
  await query(
    `insert into sheet_rows (sheet_id, position, values)
     select sheet_id, 9, replace(replace(values::text, 'bob@', 'new@'), 'Tick box', 'Later')::jsonb
     from sheet_rows where sheet_id = $1`,
    [listId],
  );

  await audience.save({ ticks: tickEverything(needs) });
  await audience.plan();

  expect(await audience.planned()).toEqual([hash(at('bob'))]);
  expect(await audience.unconfirmed()).toEqual([{ ...counted, leftOut: 1 }]);
  expect(await readNeeds(workspace, shown, audience.id)).toMatchObject({
    answers: [
      { how: plugin.replace('Tick box', 'Later'), count: 1, isNew: true },
      { how: plugin, count: 1, isNew: false },
    ],
    agreement: {
      waiting: 1,
      given: { byName: 'Ada Lovelace', platforms: ['meta'], ways: ['email'] },
    },
  });
});

test('an audience without a list asks for the leads a workflow added', async () => {
  const workspace = await openWorkspace();
  const { createList, send, workspaceId } = workspace;
  const listId = await createList([{ work_email: at('ada') }]);
  const audience = await openAudience(workspace, { listId, platforms: ['meta'] });
  const otherId = await createList([{ ...german, work_email: at('bob') }], 'Others');
  const rows = await query<{ id: string }>('select id from sheet_rows where sheet_id = $1', [
    otherId,
  ]);
  for (const { id: rowId } of rows) {
    const added = { workspaceId, audienceId: audience.id, rowId, workflowId: randomUUID() };
    await database.transaction((transaction) => addAudienceMember(transaction, added));
  }

  const without: Shown = { listId: null, platforms: ['meta'] };
  expect(await readNeeds(workspace, without, audience.id)).toMatchObject({
    ...{ answers: [{ how: plugin, count: 1 }], hasUsPeople: false },
  });
  const nowhere = { ...without, match: byEmail };
  expect((await send('POST', '/audiences/estimate', nowhere)).status).toBe(400);
  const stranger = await openWorkspace();
  const foreign = { ...nowhere, audienceId: audience.id };
  expect((await stranger.send('POST', '/audiences/estimate', foreign)).status).toBe(404);
});

test('the form and the sync agree about answers that nobody can confirm', async () => {
  const workspace = await openWorkspace();
  const answers = Array.from({ length: 520 }, (_, index) => `${plugin}?order=${1000 + index}`);
  const leads = [...answers, 'a'.repeat(301)].map((how, index) => ({
    ...{ ...german, ads_agreement: how, work_email: at(`p${index}`) },
  }));
  const american = { work_email: at('ada') };
  const shown: Shown = {
    listId: await workspace.createList([...leads, american]),
    platforms: ['linkedin', 'meta'],
  };
  const audience = await openAudience(workspace, shown);
  const before = await readEstimate(workspace, shown, audience.id);
  expect(before.needs).toMatchObject({ otherAnswers: 21, agreement: { waiting: 500 } });
  expect(before.platforms).toMatchObject(
    shown.platforms.map((platform) => ({
      ...{ platform, upTo: 501 },
      leftOut: [{ country: 'DE', reason: 'not_confirmed', count: 21 }],
    })),
  );
  await audience.plan();
  expect(await audience.unconfirmed()).toEqual(
    shown.platforms.map((platform) => ({ ...counted, platform, leftOut: 501, otherAnswers: 21 })),
  );

  await audience.save({ ticks: tickEverything(before.needs) });
  await audience.plan();

  expect(await audience.planned()).toHaveLength(501 * 2);
  const after = await readEstimate(workspace, shown, audience.id);
  expect(after.platforms.map(({ upTo }) => upTo)).toEqual([501, 501]);
  expect(after.needs).toMatchObject({ otherAnswers: 21, agreement: { waiting: 0 } });
  expect(await audience.unconfirmed()).toEqual(
    shown.platforms.map((platform) => ({ ...counted, platform, otherAnswers: 21 })),
  );
});

test('a tick given before the same request is sent again is stored', async () => {
  const workspace = await openWorkspace();
  const listId = await workspace.createList([{ ...german, work_email: at('bob') }]);
  await workspace.connect('meta');
  const request = {
    ...{ listId, platforms: ['meta'], match: byEmail, name: 'Buyers', requestId: randomUUID() },
  };
  const first = await workspace.send('POST', '/audiences', request);
  const again = await workspace.send('POST', '/audiences', {
    ...{ ...request, ticks: { answers: [plugin] } },
  });

  expect([first.status, again.status]).toEqual([201, 200]);
  expect(again.body).toEqual(first.body);
  const { id } = createdSchema.parse(again.body);
  expect(
    await query('select kind, answers from audience_permissions where audience_id = $1', [id]),
  ).toEqual([{ kind: 'agreement', answers: [plugin] }]);
});
