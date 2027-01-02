import { randomUUID } from 'node:crypto';
import { addAudienceMember } from '@swift-wing/database';
import { adPlatforms } from '@swift-wing/shared';
import type { AdPlatform } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { agreed, hash, hashEmails, openAudiences } from '../../tests/open-audiences.ts';
import type { AudienceLead } from '../../tests/open-audiences.ts';

const audiences = await openAudiences();
const { createSynced, database, fake, query, readHistory, saveCountries, sync } = audiences;

const byEmail = { name: false, email: true, phone: false };
const everyWay = { name: true, email: true, phone: true };
const germany = { country: 'Germany' };
const adaPhone = '+12127365000';
const berlin = '+4930901820';
const at = (name: string) => `${name}@shop.example`;
const mail = (name: string) => ({ work_email: at(name) });

type Audience = Awaited<ReturnType<typeof createSynced>>;

async function syncAgain(audience: Audience) {
  fake.requests.length = 0;
  await audience.request();
  return sync(audience.targetId);
}

function listSends() {
  return fake.requests.filter(({ path }) => /users|audienceMembers/.test(path));
}

function wasSent(text: string) {
  return fake.requests.some(({ body }) => body.includes(text));
}

async function addByWorkflow(audience: Audience, leads: readonly AudienceLead[]) {
  const { audienceId, platform, workspaceId } = audience;
  const other = await createSynced({ leads, platform, workspaceId });
  for (const rowId of await other.leads.rowIds()) {
    await database.transaction((transaction) =>
      addAudienceMember(transaction, { workspaceId, audienceId, rowId, workflowId: randomUUID() }),
    );
  }
}

const notes = {
  american: { ...mail('american'), name: 'Ada Lovelace', company: 'Engines', phone: adaPhone },
  dated: { ...mail('dated'), ...germany, ...agreed, name: 'Grace Hopper', company: 'Compilers' },
  undated: { ...mail('undated'), ...germany },
  saudi: { ...mail('saudi'), country: 'Saudi Arabia' },
  datedSaudi: { ...mail('dated-saudi'), country: 'Saudi Arabia', ...agreed },
  egyptian: { ...mail('egyptian'), country: 'Egypt', ...agreed },
  saudiPhone: { ...mail('saudi-phone'), phone: '00966500000101' },
  nowhere: { ...mail('nowhere'), country: '', phone: '+12127365001' },
  found: { ...mail('found'), ...germany, ...agreed },
  foundWithPhone: { ...mail('found-with-phone'), ...germany, ...agreed, phone: berlin },
  americanTwin: { ...mail('twin'), name: 'Alan Turing' },
  frenchTwin: { ...mail('twin-two'), name: 'Alan Turing', country: 'France' },
  datedTwin: { ...mail('dated-twin'), country: 'France', ...agreed },
  undatedTwin: { ...mail('dated-twin-two'), country: 'France' },
} satisfies Record<string, AudienceLead>;
const phoneHashes: Record<AdPlatform, string[]> = {
  linkedin: [],
  meta: [hash(adaPhone.slice(1)), hash(berlin.slice(1))],
  google_ads: [hash(adaPhone), hash(berlin)],
};

test.each(
  adPlatforms.flatMap((platform) => [
    [platform, 'of the list'] as const,
    [platform, 'added by a workflow'] as const,
  ]),
)('%s gets only the leads that may be sent (%s)', async (platform, origin) => {
  const leads = Object.values(notes);
  const isAdded = origin === 'added by a workflow';
  const own = isAdded ? [{ ...mail('first') }] : leads;
  const audience = await createSynced({ platform, match: everyWay, leads: own });
  if (isAdded) {
    await addByWorkflow(audience, leads);
  }
  await query(
    `update sheet_rows set values = replace(values::text, '-two@', '@')::jsonb,
       origins = case when values ->> '3' = any($1) then '{"3":"finder"}'::jsonb else origins end
     where sheet_id in (select id from sheets where workspace_id = $2)`,
    [['found', 'found-with-phone'].map(at), audience.workspaceId],
  );

  await sync(audience.targetId);

  const people = ['american', 'dated', 'dated-twin', ...(isAdded ? ['first'] : [])];
  expect(audience.readPeople()).toEqual([
    [...hashEmails(people.map(at)), ...phoneHashes[platform]].toSorted(),
  ]);
  for (const name of ['saudi', 'egyptian', 'found', 'nowhere', 'twin', 'undated']) {
    expect(wasSent(hash(at(name)))).toBe(false);
  }
  expect([wasSent('Lovelace'), wasSent('Hopper')]).toEqual([platform === 'linkedin', false]);
});

test.each([['SA'], ['EG']])('a company that also works in %s sends nobody', async (country) => {
  const audience = await createSynced({
    platform: 'meta',
    leads: [mail('ada'), { ...mail('dated'), ...agreed }],
  });
  await saveCountries(audience.workspaceId, ['US', country]);
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([[]]);
});

test('without a tick nobody is sent, and the groups say why', async () => {
  const audience = await createSynced({
    platform: 'meta',
    ticks: [],
    leads: [mail('ada'), { ...mail('dated'), ...germany, ...agreed }, { ...mail('x'), ...germany }],
  });

  await sync(audience.targetId);

  expect(listSends()).toEqual([]);
  expect(await audience.readTargetRow()).toMatchObject({
    ...{ lead_count: 3, usable_count: 0, synced_revision: 1 },
    left_out: [
      { country: 'US', reason: 'not_confirmed', count: 1 },
      { country: 'DE', reason: 'not_confirmed', count: 1 },
      { country: 'DE', reason: 'no_agreement', count: 1 },
    ],
    tick_needs: [
      { kind: 'agreement', needed: 1, leftOut: 1, kept: 0, otherAnswers: 0, otherKept: 0 },
      { kind: 'us_notice', needed: 1, leftOut: 1, kept: 0, otherAnswers: 0, otherKept: 0 },
    ],
  });
  expect(await audience.listSyncs()).toMatchObject([{ status: 'finished', left_out_count: 3 }]);

  await audience.tick({ kind: 'us_notice' });
  await syncAgain(audience);
  expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
});

test('an answer that nobody ticked sends nobody, and the newest tick counts', async () => {
  const audience = await createSynced({
    platform: 'meta',
    leads: [
      { ...mail('plugin'), ...germany, ...agreed },
      { ...mail('later'), ...germany, ...agreed, ads_agreement: 'Tick box in our plugin, later' },
      { ...mail('paper'), ...germany, ...agreed, ads_agreement: 'On paper' },
    ],
  });
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([[hash(at('plugin'))]]);

  await audience.tick({ kind: 'agreement', answers: ['On paper'] });
  await syncAgain(audience);
  expect(audience.readPeople()).toEqual([hashEmails([at('plugin'), at('paper')])]);
  expect(wasSent(hash(at('plugin')))).toBe(false);
  expect(wasSent(hash(at('later')))).toBe(false);
  expect(await audience.readTargetRow()).toMatchObject({
    ...{ lead_count: 3, usable_count: 2 },
    left_out: [{ country: 'DE', reason: 'not_confirmed', count: 1 }],
    tick_needs: [
      { kind: 'agreement', needed: 3, leftOut: 1, kept: 1, otherAnswers: 0, otherKept: 0 },
    ],
  });
});

test('people whose answer nobody can confirm are counted alone, and no tick is asked for them', async () => {
  const leads = Array.from({ length: 502 }, (_, index) => ({
    ...{ ...mail(`p${index}`), ...germany, ...agreed },
    ads_agreement: index === 501 ? 'a'.repeat(301) : `Form ${1000 + index}`,
  }));
  const audience = await createSynced({ platform: 'meta', ticks: [], leads });
  await sync(audience.targetId);
  const counted = {
    kind: 'agreement',
    needed: 500,
    leftOut: 500,
    kept: 0,
    otherAnswers: 2,
    otherKept: 0,
  };
  expect(await audience.readTargetRow()).toMatchObject({
    ...{ usable_count: 0, tick_needs: [counted] },
    left_out: [{ country: 'DE', reason: 'not_confirmed', count: 502 }],
  });

  const answers = leads.slice(0, 500).map((lead) => lead.ads_agreement);
  await audience.tick({ kind: 'agreement', answers });
  await syncAgain(audience);
  expect(await audience.readTargetRow()).toMatchObject({
    ...{ usable_count: 500, tick_needs: [{ ...counted, leftOut: 0 }] },
    left_out: [{ country: 'DE', reason: 'not_confirmed', count: 2 }],
  });
});

test('somebody who was sent and whose answer nobody can confirm now is kept, not left out', async () => {
  const long = { ads_agreement: 'a'.repeat(301) };
  const audience = await createSynced({
    platform: 'meta',
    leads: [{ ...mail('dated'), ...germany, ...agreed }],
  });
  await sync(audience.targetId);
  await audience.leads.setField(0, 'ads_agreement', long.ads_agreement);
  await addByWorkflow(audience, [{ ...mail('new'), ...germany, ...agreed, ...long }]);

  await syncAgain(audience);

  expect(audience.readPeople()).toEqual([[hash(at('dated'))]]);
  expect(listSends()).toEqual([]);
  expect(await audience.readTargetRow()).toMatchObject({
    ...{ lead_count: 2, usable_count: 1 },
    left_out: [{ country: 'DE', reason: 'not_confirmed', count: 1 }],
    tick_needs: [
      { kind: 'agreement', needed: 0, leftOut: 0, kept: 0, otherAnswers: 1, otherKept: 1 },
    ],
  });
});

test('a phone switched on without a new tick is not sent, and nobody is taken out', async () => {
  const leads = [
    { ...mail('ada'), phone: adaPhone },
    { ...mail('grace'), phone: '+12127365001' },
    mail('linus'),
  ];
  const audience = await createSynced({ platform: 'meta', leads });
  await sync(audience.targetId);
  const everybody = ['ada', 'grace', 'linus'].map(at);
  const match = { ...byEmail, phone: true };
  await audience.setMatch(match);
  await addByWorkflow(audience, [mail('new')]);

  await syncAgain(audience);

  expect(listSends()).toEqual([]);
  expect(audience.readPeople()).toEqual([hashEmails(everybody)]);
  expect(await audience.readTargetRow()).toMatchObject({
    ...{ lead_count: 4, usable_count: 3 },
    left_out: [{ country: 'US', reason: 'not_confirmed', count: 1 }],
    tick_needs: [
      { kind: 'us_notice', needed: 4, leftOut: 1, kept: 3, otherAnswers: 0, otherKept: 0 },
    ],
  });

  await audience.leads.setEmail(1, at('grace-new'));
  await syncAgain(audience);
  expect(audience.readPeople()).toEqual([hashEmails([at('ada'), at('linus')])]);

  await audience.tick({ kind: 'us_notice', match });
  await syncAgain(audience);
  const phones = [adaPhone, '+12127365001'].map((phone) => hash(phone.slice(1)));
  expect(audience.readPeople()).toEqual([
    [...hashEmails(['ada', 'grace-new', 'linus', 'new'].map(at)), ...phones].toSorted(),
  ]);
});

test('somebody who stays is not sent again when a person with the same phone leaves', async () => {
  const match = { ...everyWay, name: false };
  const audience = await createSynced({
    ...{ platform: 'meta', match },
    leads: [{ ...mail('ada'), phone: adaPhone }, mail('grace')],
  });
  await sync(audience.targetId);
  await query(
    `update audience_members set identifiers = identifiers || $2::text[] where target_id = $1`,
    [audience.targetId, [hash(adaPhone.slice(1))]],
  );
  await audience.leads.setDeleted(0, true);
  await audience.tick({ kind: 'us_notice', match: byEmail });

  await syncAgain(audience);

  expect(audience.readPeople()).toEqual([[hash(at('grace'))]]);
  expect(listSends()).toHaveLength(1);
  expect(wasSent(hash(at('grace')))).toBe(false);
});

test('without the tick for Google nothing is made or sent there', async () => {
  const audience = await createSynced({
    platform: 'google_ads',
    ticks: ['agreement', 'us_notice'],
    leads: [mail('ada'), { ...mail('dated'), ...germany, ...agreed }],
  });
  fake.requests.length = 0;

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([]);
  expect(fake.requests).toEqual([]);
  expect(await audience.readTargetRow()).toMatchObject({
    ...{ external_audience_id: null, synced_revision: 1, usable_count: 0 },
    left_out: [
      { country: 'US', reason: 'not_confirmed', count: 1 },
      { country: 'DE', reason: 'not_confirmed', count: 1 },
    ],
    tick_needs: [
      { kind: 'agreement', needed: 1, leftOut: 0, kept: 0, otherAnswers: 0, otherKept: 0 },
      { kind: 'us_notice', needed: 1, leftOut: 0, kept: 0, otherAnswers: 0, otherKept: 0 },
      { kind: 'google_first_party', needed: 2, leftOut: 2, kept: 0, otherAnswers: 0, otherKept: 0 },
    ],
  });

  await audience.tick({ kind: 'google_first_party' });
  await syncAgain(audience);
  expect(await audience.readTargetRow()).toMatchObject({
    tick_needs: [{ leftOut: 0 }, { leftOut: 0 }, { needed: 2, leftOut: 0, kept: 0 }],
  });
  expect(audience.readPeople()).toEqual([hashEmails([at('ada'), at('dated')])]);
});

test.each(['the tick for Google', 'the countries of the company'])(
  'people still leave without %s, and nobody joins',
  async (missing) => {
    const dated = ['ada', 'grace', 'linus'].map((name) => ({ ...mail(name), ...agreed }));
    const audience = await createSynced({ platform: 'google_ads', leads: dated });
    await sync(audience.targetId);
    await audience.leads.setDeleted(0, true);
    await audience.leads.setEmail(1, at('grace-new'));
    await addByWorkflow(audience, [{ ...mail('new'), ...agreed }]);
    await query(
      missing === 'the tick for Google'
        ? `delete from audience_permissions where workspace_id = $1 and kind = 'google_first_party'`
        : 'delete from company_countries where workspace_id = $1',
      [audience.workspaceId],
    );

    await syncAgain(audience);

    expect(audience.readPeople()).toEqual([[hash(at('linus'))]]);
    expect(wasSent(hash(at('new')))).toBe(false);
    expect(wasSent(hash(at('grace-new')))).toBe(false);
  },
);

test('a tick that stops covering everything after planning sends nobody and keeps everybody', async () => {
  const audience = await createSynced({
    platform: 'google_ads',
    leads: [mail('ada'), { ...mail('dated'), ...agreed }],
  });
  await sync(audience.targetId);
  await audience.leads.setField(1, 'agreed_to_ads_on', '2026-05-04');
  await addByWorkflow(audience, [mail('new')]);
  await audience.request();
  fake.requests.length = 0;

  await sync(audience.targetId, {
    change: (activities) => ({
      planAudienceSync: async (request) => {
        const plan = await activities.planAudienceSync(request);
        await audience.setMatch({ ...byEmail, phone: true });
        return plan;
      },
    }),
  });

  expect(listSends()).toEqual([]);
  expect(audience.readPeople()).toEqual([hashEmails([at('ada'), at('dated')])]);
  expect((await audience.listSyncs()).at(-1)).toMatchObject({
    ...{ status: 'finished', added_count: 0, removed_count: 0, left_out_count: 1 },
  });
});

const ingestSchema = z.object({
  audienceMembers: z.array(
    z.object({
      userData: z.object({ userIdentifiers: z.array(z.record(z.string(), z.string())) }),
      consent: z.record(z.string(), z.string()).optional(),
    }),
  ),
});

type Consents = Record<string, Record<string, string> | undefined>;

function readConsent(body: string): Consents {
  const { audienceMembers } = ingestSchema.parse(JSON.parse(body));
  return Object.fromEntries(
    audienceMembers.map(({ consent, userData }) => [
      userData.userIdentifiers[0]?.['emailAddress'] ?? '',
      consent,
    ]),
  );
}

function readConsents(): Consents[] {
  return listSends()
    .filter(({ path }) => path.includes('ingest'))
    .map(({ body }) => readConsent(body));
}

const granted = { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' };

test('Google hears of an agreement only for those who gave one, in one request', async () => {
  const audience = await createSynced({
    platform: 'google_ads',
    leads: [
      mail('ada'),
      { ...mail('dated'), ...germany, ...agreed },
      { ...mail('paper'), ...agreed, ads_agreement: 'On paper' },
      { ...mail('american'), ...agreed },
    ],
  });

  await sync(audience.targetId);

  expect(readConsents()).toEqual([
    {
      [hash(at('ada'))]: undefined,
      [hash(at('dated'))]: granted,
      [hash(at('paper'))]: undefined,
      [hash(at('american'))]: granted,
    },
  ]);
});

test.each(adPlatforms)('a changed date is news for Google only (%s)', async (platform) => {
  const audience = await createSynced({
    platform,
    leads: [{ ...mail('dated'), ...germany, ...agreed }, mail('ada')],
  });
  await sync(audience.targetId);
  await audience.leads.setField(0, 'agreed_to_ads_on', '2026-05-04');

  await syncAgain(audience);

  expect(audience.readPeople()).toEqual([hashEmails([at('dated'), at('ada')])]);
  expect(readConsentsOrNone(platform)).toEqual(
    platform === 'google_ads' ? [{ [hash(at('dated'))]: granted }] : [],
  );
  expect(wasSent(hash(at('ada')))).toBe(false);
});

function readConsentsOrNone(platform: AdPlatform) {
  return platform === 'google_ads' ? readConsents() : listSends();
}

test.each(adPlatforms)(
  'a deleted date and a stricter country take a lead out of %s',
  async (platform) => {
    const audience = await createSynced({
      platform,
      leads: [
        { ...mail('dated'), ...germany, ...agreed },
        mail('moved'),
        { ...mail('closed'), ...agreed },
        mail('ada'),
      ],
    });
    await sync(audience.targetId);
    expect(audience.readPeople()[0]).toHaveLength(4);

    await audience.leads.setField(0, 'agreed_to_ads_on', '');
    await audience.leads.setField(1, 'country', 'Germany');
    await audience.leads.setField(2, 'country', 'Egypt');
    await syncAgain(audience);

    expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
  },
);

test.each([
  ['was sent before', true],
  ['is new', false],
])(
  'somebody who loses the date between two tries of planning is not planned (%s)',
  async (_, wasSentBefore) => {
    const leads = Array.from({ length: 2100 }, (__, index) => ({
      ...mail(`person${index}`),
      ...germany,
      ...agreed,
    }));
    const audience = await createSynced({ platform: 'meta', leads });
    if (wasSentBefore) {
      await sync(audience.targetId);
      await audience.request();
      fake.requests.length = 0;
    }
    await query('create sequence pages_of_plan');
    await query(
      `create function break_second_page() returns trigger language plpgsql as
         'begin if nextval(''pages_of_plan'') = 2 then raise exception ''It broke''; end if;
          return null; end'`,
    );
    await query(
      `create trigger break_second_page after insert on audience_members
         for each statement execute function break_second_page()`,
    );
    let tries = 0;

    const workflowId = await sync(audience.targetId, {
      change: (activities) => ({
        planAudienceSync: async (request) => {
          tries += 1;
          if (tries === 2) {
            await audience.leads.setField(0, 'agreed_to_ads_on', '');
          }
          return activities.planAudienceSync(request);
        },
      }),
    }).finally(async () => {
      await query('drop trigger break_second_page on audience_members');
      await query('drop function break_second_page');
      await query('drop sequence pages_of_plan');
    });

    expect(tries).toBe(2);
    const people = audience.readPeople()[0] ?? [];
    expect(people).toHaveLength(2099);
    expect(people).not.toContain(hash(at('person0')));
    expect(wasSent(hash(at('person0')))).toBe(wasSentBefore);
    const history = await readHistory(workflowId);
    for (const secret of ['shop.example', hash(at('person0')), 'Tick box', '2026-04-03']) {
      expect(history).not.toContain(secret);
    }
  },
);

test('Temporal and the log never hold a detail of a person, also while planning fails', async () => {
  const audience = await createSynced({
    ...{ platform: 'linkedin', match: everyWay },
    leads: [{ ...notes.american }, { ...notes.dated }, { ...notes.undated }],
  });
  const workflowId = await sync(audience.targetId);
  const texts = [
    await readHistory(workflowId),
    JSON.stringify(audiences.log.mock.calls),
    JSON.stringify((await audience.readTargetRow())['left_out']),
  ].join('\n');
  for (const secret of [
    'shop.example',
    hash(at('american')),
    'Lovelace',
    '2127365000',
    'Engines',
  ]) {
    expect(texts).not.toContain(secret);
  }
});
