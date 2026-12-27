import { randomUUID } from 'node:crypto';
import { addAudienceMember, claimDataSource, removeAudienceMember } from '@swift-wing/database';
import { ApplicationFailure } from '@temporalio/activity';
import { expect, test } from 'vitest';
import { hash, hashEmails, openAudiences } from '../../tests/open-audiences.ts';

const audiences = await openAudiences();
const { createSynced, database, fake, readHistory, sync } = audiences;

const ada = { name: 'Ada Lovelace', company: 'Engines', work_email: 'ada@engines.example' };
const grace = { name: 'Grace Hopper', company: 'Compilers', work_email: 'grace@compilers.example' };
const linus = { name: 'Linus Example', company: 'Kernels', work_email: 'linus@kernels.example' };
const emails = [ada, grace, linus].map(({ work_email }) => work_email);
const usersPath = /users|audienceMembers/;

function countSends() {
  return fake.requests.filter(({ path }) => usersPath.test(path)).length;
}

test.each(['linkedin', 'meta', 'google_ads'] as const)(
  'sends a list to %s, then says nothing when nothing changed',
  async (platform) => {
    const audience = await createSynced({ platform, leads: [ada, grace, { name: 'Nobody' }] });

    await sync(audience.targetId);

    expect(audience.readPeople()).toEqual([hashEmails(emails.slice(0, 2))]);
    expect(await audience.readTargetRow()).toMatchObject({
      status: 'matching',
      lead_count: 3,
      usable_count: 2,
      synced_revision: 1,
    });
    expect(await audience.listSyncs()).toEqual([
      expect.objectContaining({
        kind: 'first',
        status: 'finished',
        added_count: 2,
        removed_count: 0,
        without_details_count: 1,
        planned_count: 2,
      }),
    ]);

    const sends = countSends();
    await audience.request('daily');
    await sync(audience.targetId);
    await audience.request('change');
    await sync(audience.targetId);

    expect(countSends()).toBe(sends);
    expect(await audience.listSyncs()).toEqual([
      expect.objectContaining({ kind: 'first' }),
      expect.objectContaining({ kind: 'daily', added_count: 0, removed_count: 0 }),
    ]);
  },
);

test('a changed email leaves and arrives in one sync, and people who left are taken out', async () => {
  const audience = await createSynced({ leads: [ada, grace, linus] });
  await sync(audience.targetId);

  await audience.leads.setEmail(0, 'countess@engines.example');
  await audience.leads.setDeleted(1, true);
  await audience.request();
  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([
    hashEmails(['countess@engines.example', linus.work_email]),
  ]);
  expect((await audience.listSyncs()).at(-1)).toMatchObject({
    kind: 'manual',
    added_count: 1,
    removed_count: 2,
  });
});

function createRandom(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}

test.each([11, 29, 83])(
  'after random changes the platform has exactly the people of the list (%i)',
  async (seed) => {
    const random = createRandom(seed);
    const people = Array.from({ length: 12 }, (_, index) => ({
      name: `Person ${index}`,
      work_email: `person${index}@kestrel.example`,
      isDeleted: false,
      isOptedOut: false,
    }));
    const audience = await createSynced({ platform: 'meta', leads: people });
    await sync(audience.targetId);
    let made = 0;
    const optedOut = new Set<string>();
    for (let round = 0; round < 4; round += 1) {
      for (let change = 0; change < 5; change += 1) {
        const index = random(people.length);
        const person = people[index];
        if (person === undefined) {
          continue;
        }
        const kind = random(4);
        if (kind === 0) {
          person.isDeleted = !person.isDeleted;
          await audience.leads.setDeleted(index, person.isDeleted);
        } else if (kind === 1) {
          optedOut.add(person.work_email);
          await audience.optOut(person.work_email);
        } else {
          made += 1;
          person.work_email =
            kind === 2 ? `new${made}@kestrel.example` : (people[random(12)]?.work_email ?? '');
          await audience.leads.setEmail(index, person.work_email);
        }
      }
      await audience.request();
      await sync(audience.targetId);

      const expected = people.filter(
        ({ isDeleted, work_email }) => !isDeleted && !optedOut.has(work_email),
      );
      const unique = [...new Set(expected.map(({ work_email }) => work_email))];
      expect(audience.readPeople()).toEqual([hashEmails(unique)]);
      expect(await audience.readTargetRow()).toMatchObject({
        lead_count: expected.length,
        usable_count: unique.length,
      });
    }
  },
);

test.each(['sendAudienceBatch', 'ensureAudience'] as const)(
  'a worker that dies after %s changed the platform repeats it without counting twice',
  async (activity) => {
    const audience = await createSynced({ platform: 'meta', leads: [ada, grace] });
    let deaths = 0;
    const { targetId } = audience;

    await sync(targetId, {
      change: (activities) => ({
        [activity]: async (request: never) => {
          const isFirst = deaths === 0;
          deaths += 1;
          if (!isFirst) {
            return activities[activity](request);
          }
          await audiences.query(
            `create or replace function die() returns trigger language plpgsql as
               'begin raise exception ''The worker died''; end'`,
          );
          const [column, table] =
            activity === 'ensureAudience'
              ? ['update of external_audience_id', 'audience_targets']
              : ['update of added_count', 'audience_syncs'];
          await audiences.query(
            `create trigger die before ${column} on ${table} for each row execute function die()`,
          );
          try {
            return await activities[activity](request);
          } finally {
            await audiences.query(`drop trigger die on ${table}`);
          }
        },
      }),
    });

    expect(deaths).toBeGreaterThan(1);
    expect(audience.readPeople()).toEqual([hashEmails([ada.work_email, grace.work_email])]);
    expect(await audience.listSyncs()).toEqual([
      expect.objectContaining({ status: 'finished', added_count: 2, removed_count: 0 }),
    ]);
  },
);

test.each([
  ['linkedin', /^\/rest\/dmpSegments$/],
  ['meta', /customaudiences$/],
  ['google_ads', /userLists$/],
] as const)('a lost answer to making an audience leaves one at %s', async (platform, path) => {
  const audience = await createSynced({ platform, leads: [ada] });
  fake.interrupt({ platform, path, method: 'POST', isChangeMade: true, answer: 'connection_lost' });

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
});

test('sends 12,000 people to LinkedIn in three batches', async () => {
  const leads = Array.from({ length: 12_000 }, (_, index) => ({
    name: `Person ${index}`,
    work_email: `person${index}@kestrel.example`,
  }));
  const audience = await createSynced({ leads });

  await sync(audience.targetId);

  expect(countSends()).toBe(3);
  expect(audience.readPeople()[0]).toHaveLength(12_000);
  expect((await audience.listSyncs())[0]).toMatchObject({ added_count: 12_000 });
});

test('waits as long as the platform asks, and keeps the wait for the whole account', async () => {
  const audience = await createSynced({ leads: [ada] });
  fake.interrupt({
    platform: 'linkedin',
    path: usersPath,
    answer: { status: 429, headers: { 'retry-after': '7200' } },
  });

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
  const [connection] = await audiences.query<{ blocked_until: Date }>(
    'select blocked_until from connections where id = $1',
    [audience.connectionId],
  );
  expect(connection?.blocked_until.getTime()).toBeGreaterThan(Date.now() + 3_600_000);
});

test('a platform that breaks for a while is tried again', async () => {
  const audience = await createSynced({ platform: 'google_ads', leads: [ada] });
  fake.interrupt({
    platform: 'google_ads',
    path: usersPath,
    times: 5,
    answer: { status: 503 },
  });

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
});

test('a platform that never answers fails the sync after a day, with a notice', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada] });
  fake.interrupt({ platform: 'meta', path: usersPath, times: 1000, answer: { status: 503 } });

  await sync(audience.targetId);

  expect(await audience.readTargetRow()).toMatchObject({
    status: 'failed',
    failure: 'no_answer',
    synced_revision: 1,
  });
  expect(await audience.listSyncs()).toEqual([
    expect.objectContaining({ status: 'failed', failure: 'no_answer' }),
  ]);
  const notices = await audiences.query('select * from notices where workspace_id = $1', [
    audience.workspaceId,
  ]);
  expect(notices).toEqual([
    expect.objectContaining({
      kind: 'failure',
      text: "Meta didn't answer for a day. We try again at the next check.",
      path: `/ads/${audience.audienceId}`,
    }),
  ]);
});

test('a failure of one platform is not repeated, and the next request tries again', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada] });
  fake.setAccounts('meta', [
    { id: '20411873', name: 'Kestrel Robotics', currency: 'EUR', state: 'terms_not_accepted' },
  ]);

  await sync(audience.targetId);
  expect(await audience.readTargetRow()).toMatchObject({
    status: 'failed',
    failure: 'terms_not_accepted',
  });

  fake.setAccounts('meta', [
    { id: '20411873', name: 'Kestrel Robotics', currency: 'EUR', state: 'open' },
  ]);
  const count = fake.requests.length;
  await sync(audience.targetId);
  expect(fake.requests).toHaveLength(count);

  await audience.request();
  await sync(audience.targetId);
  expect(await audience.readTargetRow()).toMatchObject({ status: 'matching', failure: null });
  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
});

test('an access token that ended is renewed on the way', async () => {
  const audience = await createSynced({ platform: 'google_ads', leads: [ada] });
  fake.endAccessTokens('google_ads');

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
});

test('an account that signs out in the middle stops the sync and keeps the status', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada, grace] });
  await sync(audience.targetId);
  await audience.leads.setDeleted(0, true);
  await audience.request();
  fake.signOut('meta');

  await sync(audience.targetId);

  expect(await audience.readTargetRow()).toMatchObject({ status: 'matching', failure: null });
  expect((await audience.listSyncs()).at(-1)).toMatchObject({
    status: 'failed',
    failure: 'signed_out',
  });
  const [connection] = await audiences.query('select status from connections where id = $1', [
    audience.connectionId,
  ]);
  expect(connection).toEqual({ status: 'signed_out' });
});

test('an audience deleted at the platform is made again with everybody', async () => {
  const audience = await createSynced({ leads: [ada, grace] });
  await sync(audience.targetId);
  const [made] = fake.listAudiences('linkedin').slice(-1);
  fake.deleteAudience('linkedin', made?.id ?? '');
  await audience.leads.setDeleted(1, true);
  await audience.request();

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
  expect((await audience.listSyncs()).at(-1)).toMatchObject({ kind: 'repair', added_count: 1 });
});

test('people who asked not to be contacted are never sent, and leave while paused', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada, grace, linus] });
  await audience.optOut(ada.work_email);
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([hashEmails(emails.slice(1))]);

  await audiences.query('update audiences set paused_at = now() where id = $1', [
    audience.audienceId,
  ]);
  await audience.leads.setEmail(2, 'new@kernels.example');
  await audience.optOut(grace.work_email);
  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(linus.work_email)]]);
  expect(await audience.listSyncs()).toHaveLength(1);
  expect(fake.requests.some(({ body }) => body.includes(hash(ada.work_email)))).toBe(false);
});

test('somebody who opts out while a sync runs is not sent', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada, grace] });

  await sync(audience.targetId, {
    change: (activities) => ({
      planAudienceSync: async (request) => {
        const plan = await activities.planAudienceSync(request);
        await audience.optOut(grace.work_email);
        return plan;
      },
    }),
  });

  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
  expect(fake.requests.some(({ body }) => body.includes(hash(grace.work_email)))).toBe(false);
});

test('pausing stops before the next batch, and resuming continues the same sync', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada] });
  const setPaused = (isPaused: boolean) =>
    audiences.query('update audiences set paused_at = case when $2 then now() end where id = $1', [
      audience.audienceId,
      isPaused,
    ]);

  await sync(audience.targetId, {
    change: (activities) => ({
      planAudienceSync: async (request) => {
        const plan = await activities.planAudienceSync(request);
        await setPaused(true);
        return plan;
      },
    }),
  });
  expect(countSends()).toBe(0);
  expect(await audience.listSyncs()).toEqual([expect.objectContaining({ status: 'running' })]);

  await setPaused(false);
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
  expect(await audience.listSyncs()).toEqual([
    expect.objectContaining({ kind: 'first', status: 'finished' }),
  ]);
});

test('Google Ads never receives an email Swiftwing found', async () => {
  const audience = await createSynced({
    platform: 'google_ads',
    leads: [ada, grace],
    match: { name: false, email: true, phone: true },
  });
  await audiences.query(
    `insert into email_checks (workspace_id, email, verification) values ($1, $2, 'verified')`,
    [audience.workspaceId, ada.work_email],
  );

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(grace.work_email)]]);
  expect(fake.requests.some(({ body }) => body.includes(hash(ada.work_email)))).toBe(false);
});

test('sample data never leaves the server', async () => {
  const audience = await createSynced({ leads: [ada] });
  await claimDataSource(database, { mode: 'sample', at: new Date() });
  fake.requests.length = 0;
  try {
    await sync(audience.targetId);
  } finally {
    await audiences.query('delete from data_source');
  }

  expect(fake.requests).toEqual([]);
  expect(await audience.listSyncs()).toEqual([]);
});

test('a lead added by a workflow stays until that workflow takes it away', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada] });
  const other = await createSynced({
    platform: 'meta',
    leads: [linus],
    workspaceId: audience.workspaceId,
  });
  const [rowId = ''] = await other.leads.rowIds();
  const addition = {
    workspaceId: audience.workspaceId,
    audienceId: audience.audienceId,
    rowId,
    workflowId: randomUUID(),
  };

  await database.transaction((transaction) => addAudienceMember(transaction, addition));
  await sync(audience.targetId);
  await audience.request('daily');
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([hashEmails([ada.work_email, linus.work_email])]);

  await database.transaction((transaction) => removeAudienceMember(transaction, addition));
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
});

test('Temporal, the log and the database never hold a token or an email', async () => {
  const audience = await createSynced({ leads: [ada, grace] });
  await audience.leads.setDeleted(1, true);
  const workflowId = await sync(audience.targetId);

  const stored = await audiences.query<{ text: string }>(
    `select m::text as text from audience_members m
     union all select c::text from connections c
     union all select s::text from connection_sign_ins s
     union all select t::text from audience_targets t`,
  );
  const texts = [
    await readHistory(workflowId),
    JSON.stringify(audiences.log.mock.calls),
    stored.map(({ text }) => text).join('\n'),
  ];
  for (const secret of [...fake.listSecrets(), ada.work_email, 'Ada Lovelace']) {
    expect(texts.filter((text) => text.includes(secret))).toEqual([]);
  }
});

test('an unexpected defect is retried and does not end the sync', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada] });
  let isFirst = true;

  await sync(audience.targetId, {
    change: (activities) => ({
      finishAudienceSync: (request) => {
        if (isFirst) {
          isFirst = false;
          throw ApplicationFailure.retryable('The database went away');
        }
        return activities.finishAudienceSync(request);
      },
    }),
  });

  expect(await audience.readTargetRow()).toMatchObject({ synced_revision: 1 });
});
