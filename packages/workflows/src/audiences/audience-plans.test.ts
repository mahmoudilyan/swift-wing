import { setTimeout as pause } from 'node:timers/promises';
import type { AdPlatform } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { agreed, hash, hashEmails, openAudiences } from '../../tests/open-audiences.ts';

const audiences = await openAudiences();
const { createSynced, database, fake, query, saveCountries, sync } = audiences;

const byEmail = { name: false, email: true, phone: false };
const byPhone = { name: false, email: false, phone: true };
const byBoth = { name: false, email: true, phone: true };
const germany = { country: 'Germany' };
const adaPhone = '+12127365000';
const berlin = '+4930901820';
const onPaper = { ...agreed, ads_agreement: 'On paper' };
const at = (name: string) => `${name}@shop.example`;
const mail = (name: string) => ({ work_email: at(name) });

type Audience = Awaited<ReturnType<typeof createSynced>>;
type Options = Parameters<typeof sync>[1];

async function syncAgain(audience: Audience, options?: Options) {
  fake.requests.length = 0;
  await audience.request();
  return sync(audience.targetId, options);
}

function wasSent(text: string) {
  return fake.requests.some(({ body }) => body.includes(text));
}

function wasAdded(text: string) {
  return fake.requests.some(
    ({ body, method, platform }) =>
      body.includes(text) && (platform === 'linkedin' ? body.includes('"ADD"') : method === 'POST'),
  );
}

function countSends() {
  return fake.requests.filter(({ path }) => /users|audienceMembers/.test(path)).length;
}

function afterPlanning(change: () => Promise<unknown>): Options {
  let isChanged = false;
  return {
    change: (activities) => ({
      planAudienceSync: async (request) => {
        const plan = await activities.planAudienceSync(request);
        if (!isChanged) {
          isChanged = true;
          await change();
        }
        return plan;
      },
    }),
  };
}

function afterBatch(status: string, change: () => Promise<unknown>): Options {
  let isChanged = false;
  return {
    change: (activities) => ({
      sendAudienceBatch: async (request) => {
        const result = await activities.sendAudienceBatch(request);
        if (result.status === status && !isChanged) {
          isChanged = true;
          await change();
        }
        return result;
      },
    }),
  };
}

const american = { ...mail('american'), phone: adaPhone };
const german = { ...mail('german'), ...germany, ...agreed };
const openBoth = (platform: AdPlatform) =>
  createSynced({ platform, match: byBoth, leads: [american, german] });

type Change = { change: (audience: Audience) => Promise<unknown>; people: string[] };
const answersChange: Record<string, Change> = {
  'the company starts to work in Saudi Arabia': {
    change: ({ workspaceId }) => saveCountries(workspaceId, ['US', 'SA']),
    people: [],
  },
  'the company starts to work in Germany': {
    change: ({ workspaceId }) => saveCountries(workspaceId, ['US', 'DE']),
    people: ['german'],
  },
  'another answer is ticked': {
    change: ({ tick }) => tick({ kind: 'agreement', answers: ['On paper'] }),
    people: ['american'],
  },
  'the notice no longer covers emails': {
    change: ({ tick }) => tick({ kind: 'us_notice', match: byPhone }),
    people: ['german'],
  },
  'the notice is gone': {
    change: ({ audienceId }) =>
      query(`delete from audience_permissions where audience_id = $1 and kind = 'us_notice'`, [
        audienceId,
      ]),
    people: ['german'],
  },
};

test.each(
  (['meta', 'linkedin'] as const).flatMap((platform) =>
    Object.entries(answersChange).map(([name, { change, people }]) => ({
      ...{ platform, name, change, people },
    })),
  ),
)('$platform gets nobody from an old plan when $name', async ({ platform, change, people }) => {
  const audience = await openBoth(platform);

  await sync(
    audience.targetId,
    afterPlanning(() => change(audience)),
  );

  for (const name of ['american', 'german']) {
    expect([name, wasSent(hash(at(name)))]).toEqual([name, people.includes(name)]);
  }
  for (const shown of await audience.listSyncs()) {
    expect(shown).toMatchObject({ status: 'finished', removed_count: 0 });
  }
});

test('a phone that was switched off after planning is not sent', async () => {
  const audience = await openBoth('meta');
  await sync(
    audience.targetId,
    afterPlanning(() => audience.setMatch(byEmail)),
  );
  expect(audience.readPeople()).toEqual([hashEmails([at('american'), at('german')])]);
  expect(wasSent(hash(adaPhone.slice(1)))).toBe(false);
});

test.each(['meta', 'linkedin'] as const)(
  'a lead that changed while %s asked us to wait is not sent',
  async (platform) => {
    const audience = await createSynced({ platform, leads: [german, mail('moved'), mail('ada')] });
    const answer = { status: 429, headers: { 'retry-after': '7200' } };
    fake.interrupt({ platform, path: /users/, answer });

    await sync(
      audience.targetId,
      afterBatch('wait', async () => {
        fake.requests.length = 0;
        await audience.leads.setField(0, 'agreed_to_ads_on', '');
        await audience.leads.setField(1, 'country', 'Germany');
      }),
    );

    expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
    expect([wasAdded(hash(at('german'))), wasAdded(hash(at('moved')))]).toEqual([false, false]);
  },
);

test('a platform that only asks us to wait fails the sync in the end', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [mail('ada')] });
  const answer = { status: 429, headers: { 'retry-after': '21600' } };
  fake.interrupt({ platform: 'meta', path: /users/, times: 1000, answer });
  await sync(audience.targetId);
  expect(await audience.readTargetRow()).toMatchObject({ status: 'failed', failure: 'no_answer' });
  expect(countSends()).toBeLessThan(12);
});

test('a first try of planning that wakes up late changes nothing', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [german, mail('ada')] });
  const results: string[] = [];

  await sync(audience.targetId, {
    change: (activities) => ({
      planAudienceSync: async (request) => {
        const blocker = await database.$client.connect();
        await blocker.query('begin');
        await blocker.query('select id from audience_targets where id = $1 for update', [
          audience.targetId,
        ]);
        const first = activities.planAudienceSync(request);
        await pause(1500);
        await audience.leads.setField(0, 'agreed_to_ads_on', '');
        const second = activities.planAudienceSync(request);
        await pause(1500);
        await blocker.query('commit');
        blocker.release();
        results.push((await first).status, (await second).status);
        return second;
      },
    }),
  });

  expect(results).toEqual(['stopped', 'planned']);
  expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
  expect(wasSent(hash(at('german')))).toBe(false);
});

test('somebody stays when their details came from another lead than the first', async () => {
  const shared = { ...germany, phone: berlin };
  const audience = await createSynced({
    ...{ platform: 'meta', match: byBoth },
    leads: [
      { ...mail('first'), ...shared },
      { ...mail('second'), ...shared, ...agreed },
    ],
  });
  await sync(audience.targetId);
  const sent = [[hash(at('second')), hash(berlin.slice(1))].toSorted()];
  expect(audience.readPeople()).toEqual(sent);

  await audience.tick({ kind: 'agreement', answers: ['By phone'] });
  await audience.leads.setField(0, 'agreed_to_ads_on', '2026-04-03');
  await audience.leads.setField(0, 'ads_agreement', 'On paper');
  await syncAgain(audience);

  expect(audience.readPeople()).toEqual(sent);
  expect(countSends()).toBe(0);
  expect(await audience.readTargetRow()).toMatchObject({
    left_out: [{ country: 'DE', reason: 'same_person', count: 1 }],
  });

  await audience.leads.setField(1, 'agreed_to_ads_on', '');
  await syncAgain(audience);
  expect(audience.readPeople()).toEqual([[]]);
});

test.each([
  ['two answers', { ...mail('paper'), ...germany, ...onPaper }, german, berlin],
  ['a lead without an email', {}, mail('german'), adaPhone],
])(
  'switching on the phone without a tick takes nobody out who has two leads (%s)',
  async (_, other, lead, phone) => {
    const audience = await createSynced({
      platform: 'meta',
      leads: [
        { ...other, phone },
        { ...lead, phone },
      ],
    });
    await sync(audience.targetId);
    expect(audience.readPeople()).toEqual([[hash(at('german'))]]);

    await audience.setMatch(byBoth);
    await syncAgain(audience);

    expect(audience.readPeople()).toEqual([[hash(at('german'))]]);
    expect(countSends()).toBe(0);
  },
);

test('Google does not keep an agreement whose date was deleted', async () => {
  const audience = await createSynced({
    platform: 'google_ads',
    leads: [{ ...mail('dated'), ...agreed }, { ...mail('newer'), ...agreed }, mail('ada')],
  });
  await sync(audience.targetId);
  expect(wasSent('CONSENT_GRANTED')).toBe(true);
  await audience.leads.setField(0, 'agreed_to_ads_on', '');
  await audience.leads.setField(1, 'agreed_to_ads_on', '2026-05-04');
  await audience.tick({ kind: 'us_notice', match: byPhone });
  await audience.tick({ kind: 'agreement', match: byPhone });

  await syncAgain(audience);

  expect(audience.readPeople()).toEqual([hashEmails([at('newer'), at('ada')])]);
});

test.each([
  [
    'the audience is paused',
    ({ audienceId }: Audience) =>
      query('update audiences set paused_at = now() where id = $1', [audienceId]),
  ],
  ['the phone is switched on', ({ setMatch }: Audience) => setMatch(byBoth)],
])('a changed date takes nobody out of Google, also when %s', async (_, change) => {
  const audience = await createSynced({
    platform: 'google_ads',
    leads: [{ ...mail('dated'), ...agreed }, mail('ada')],
  });
  await sync(audience.targetId);
  await audience.leads.setField(0, 'agreed_to_ads_on', '2026-05-04');

  await syncAgain(
    audience,
    afterBatch('sent', () => change(audience)),
  );

  expect(audience.readPeople()).toEqual([hashEmails([at('dated'), at('ada')])]);
  expect(fake.requests.filter(({ path }) => path.includes(':remove'))).toEqual([]);
});

test.each(['in the same sync', 'after another sync'])(
  'a changed date takes nobody out of Google when the tick is lost in a sync and comes back (%s)',
  async (when) => {
    const audience = await createSynced({
      platform: 'google_ads',
      leads: [{ ...mail('dated'), ...agreed }, mail('ada')],
    });
    await sync(audience.targetId);
    await audience.leads.setField(0, 'agreed_to_ads_on', '2026-05-04');
    await syncAgain(
      audience,
      afterPlanning(() =>
        query(
          `delete from audience_permissions where audience_id = $1 and kind = 'google_first_party'`,
          [audience.audienceId],
        ),
      ),
    );
    expect(countSends()).toBe(0);
    if (when === 'after another sync') {
      await syncAgain(audience);
    }
    await audience.tick({ kind: 'google_first_party' });

    await syncAgain(
      audience,
      afterBatch('sent', () =>
        query('update audiences set paused_at = now() where id = $1', [audience.audienceId]),
      ),
    );

    expect(audience.readPeople()).toEqual([hashEmails([at('dated'), at('ada')])]);
    expect(fake.requests.filter(({ path }) => path.includes(':remove'))).toEqual([]);
    expect(wasSent('CONSENT_GRANTED')).toBe(true);
  },
);

test('a deleted date replaces the agreement that Google was told about', async () => {
  const audience = await createSynced({
    platform: 'google_ads',
    leads: [{ ...mail('dated'), ...agreed }, mail('ada')],
  });
  await sync(audience.targetId);
  await audience.leads.setField(0, 'agreed_to_ads_on', '');

  await syncAgain(audience);

  const paths = fake.requests.flatMap(({ path }) => /audienceMembers:(\w+)/.exec(path)?.[1] ?? []);
  expect(paths).toEqual(['remove', 'ingest']);
  expect(wasSent('CONSENT_GRANTED')).toBe(false);
  expect(audience.readPeople()).toEqual([hashEmails([at('dated'), at('ada')])]);
});

test('somebody whom LinkedIn does not take out stays on record and is tried again', async () => {
  const audience = await createSynced({ leads: [mail('ada'), mail('grace'), mail('linus')] });
  await sync(audience.targetId);
  await audience.leads.setDeleted(0, true);
  await audience.leads.setDeleted(1, true);
  const body = { elements: [{ status: 400 }, { status: 404 }] };
  fake.interrupt({ platform: 'linkedin', path: /users/, answer: { status: 200, body } });

  await syncAgain(audience);

  expect(countSends()).toBe(1);
  expect((await audience.listSyncs()).at(-1)).toMatchObject({
    ...{ status: 'finished', removed_count: 1, not_removed_count: 1 },
  });
  const states = await query(
    `select state, sent_details is not null as is_known from audience_members
     where target_id = $1 order by state::text`,
    [audience.targetId],
  );
  expect(states).toEqual([
    { state: 'pending_remove', is_known: true },
    { state: 'sent', is_known: true },
  ]);

  await syncAgain(audience);
  expect(countSends()).toBe(1);
  expect((await audience.listSyncs()).at(-1)).toMatchObject({
    ...{ removed_count: 1, not_removed_count: 0 },
  });
  expect(['ada', 'grace'].filter((name) => wasSent(hash(at(name))))).toHaveLength(1);
});
