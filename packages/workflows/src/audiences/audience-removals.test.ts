import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { connectAccount } from '@swift-wing/connections/testing';
import {
  addAudienceMember,
  addToDoNotContact,
  createLeadList,
  deleteList,
  findAudience,
  indexLeadChanges,
  purgeLists,
  resumeAudience,
} from '@swift-wing/database';
import { adCountryRules } from '@swift-wing/shared';
import type { AdPlatform } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { agreed, hash, hashEmails, openAudiences } from '../../tests/open-audiences.ts';
import type { AudienceLead } from '../../tests/open-audiences.ts';

const audiences = await openAudiences();
const { access, clock, createSynced, database, fake, job, query, readHistory } = audiences;
const { signalWithStart, sync } = audiences;

const minute = 60_000;
const day = 24 * 60 * minute;
const byBoth = { name: false, email: true, phone: true };
const germany = { country: 'Germany' };
const office = '+12127365000';
const at = (name: string) => `${name}@shop.example`;
const mail = (name: string) => ({ work_email: at(name) });
const dated = { ...mail('dated'), ...germany, ...agreed };

type Audience = Awaited<ReturnType<typeof createSynced>>;
type Options = Parameters<typeof sync>[1];

const pausing = ({ audienceId }: Audience) =>
  query('update audiences set paused_at = now() where id = $1', [audienceId]);
const deletingList = ({ sheetId, workspaceId }: Audience) =>
  deleteList(database, { workspaceId, sheetId });
const resting = [
  ['a paused audience', pausing],
  ['a deleted list', deletingList],
] as const;

async function createFinished(
  leads: readonly AudienceLead[],
  options: Partial<Parameters<typeof createSynced>[0]> = {},
) {
  const audience = await createSynced({ platform: 'meta', ...options, leads });
  await sync(audience.targetId);
  return audience;
}

function countSignals({ targetId }: Audience) {
  const calls: unknown[][] = signalWithStart.mock.calls;
  return calls.filter(([, options]) => JSON.stringify(options).includes(targetId)).length;
}

async function askJob(audience: Audience) {
  fake.requests.length = 0;
  signalWithStart.mockClear();
  await job('syncAudiences');
  return countSignals(audience);
}

async function passDays(audience: Audience, days = 1, options?: Options) {
  clock.aheadMs += days * day;
  const signals = await askJob(audience);
  return signals === 0 ? undefined : sync(audience.targetId, options);
}

function setLastCheck({ targetId }: Audience, ago: number) {
  clock.aheadMs = 0;
  return query('update audience_targets set list_read_at = $2 where id = $1', [
    targetId,
    new Date(Date.now() - ago),
  ]);
}

function listSends() {
  return fake.requests
    .filter(({ path }) => /users|audienceMembers/.test(path))
    .map(({ body, method, path }) => {
      const isRemoval = method === 'DELETE' || path.includes(':remove') || body.includes('REMOVE');
      return { body, kind: isRemoval ? 'remove' : 'add' };
    });
}

const listKinds = () => listSends().map(({ kind }) => kind);

async function addByWorkflow(audience: Audience, lead: AudienceLead) {
  const { audienceId, platform, workspaceId } = audience;
  const other = await createSynced({ leads: [lead], platform, workspaceId });
  for (const rowId of await other.leads.rowIds()) {
    await database.transaction((transaction) =>
      addAudienceMember(transaction, { workspaceId, audienceId, rowId, workflowId: randomUUID() }),
    );
  }
}

async function countLeaving({ audienceId, workspaceId }: Audience) {
  const { platformsSetUp } = access;
  const request = { workspaceId, audienceId, platformsSetUp, at: access.now() };
  const shown = await findAudience(database, request);
  return shown?.targets.map(({ leavingCount }) => leavingCount);
}

function signOut({ connectionId }: Audience) {
  return query(
    `update connections set status = 'signed_out', signed_out_at = now(), access_token = null,
       refresh_token = null where id = $1`,
    [connectionId],
  );
}

function signIn({ platform, workspaceId }: Audience) {
  return connectAccount({ database, access, workspaceId, platform });
}

async function withStricterTable(country: string, work: () => Promise<unknown>) {
  const rule = adCountryRules.find(({ countries }) => countries.includes(country));
  if (rule === undefined) {
    throw new Error(`There is no rule for ${country}`);
  }
  const { isOff } = rule;
  Object.assign(rule, { isOff: true });
  try {
    await work();
  } finally {
    Object.assign(rule, { isOff });
  }
}

const places = [['a running audience', () => Promise.resolve()], ...resting] as const;
const platforms: readonly AdPlatform[] = ['meta', 'linkedin', 'google_ads'];

test.each(
  platforms.flatMap((platform) => places.map(([place, rest]) => ({ platform, place, rest }))),
)(
  'a deleted date and a changed country take a person out of $platform within a day ($place)',
  async ({ place, platform, rest }) => {
    const leads = [dated, mail('moved'), { ...mail('closed'), ...agreed }, mail('ada')];
    const audience = await createFinished(leads, { platform });
    await addByWorkflow(audience, mail('new'));
    await audience.leads.setField(0, 'agreed_to_ads_on', '');
    await audience.leads.setField(1, 'country', 'Germany');
    await audience.leads.setField(2, 'country', 'Egypt');
    await rest(audience);

    await passDays(audience);

    const isRunning = place === 'a running audience';
    const people = isRunning ? ['ada', 'new'] : ['ada'];
    expect(audience.readPeople()).toEqual([hashEmails(people.map(at))]);
    expect(listKinds()).toEqual(isRunning ? ['remove', 'add'] : ['remove']);
  },
);

test.each(places)('a stricter table takes a person out within a day (%s)', async (_, rest) => {
  const audience = await createFinished([dated, mail('ada')]);
  await rest(audience);
  await withStricterTable('DE', () => passDays(audience));
  expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
});

test.each(resting)(
  'a lead that was deleted or has another email leaves, and its new email waits (%s)',
  async (_, rest) => {
    const audience = await createFinished([mail('gone'), mail('old'), mail('ada')]);
    await audience.leads.setDeleted(0, true);
    await audience.leads.setEmail(1, at('fresh'));
    await rest(audience);

    await passDays(audience);

    expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
    expect(listKinds()).toEqual(['remove']);
  },
);

test.each(resting)(
  'a colleague leaves with the shared phone that goes on do not contact (%s)',
  async (_, rest) => {
    const leads = [{ ...mail('ada'), phone: office }, mail('linus')];
    const audience = await createFinished(leads, { match: byBoth });
    expect(audience.readPeople()[0]).toContain(hash(office.slice(1)));
    await rest(audience);
    await addToDoNotContact(database, {
      workspaceId: audience.workspaceId,
      leadKeys: [{ kind: 'email', key: at('grace') }],
      phones: [office],
    });

    clock.aheadMs = 2 * minute;
    expect(await askJob(audience)).toBe(1);
    await sync(audience.targetId);

    expect(audience.readPeople()).toEqual([[hash(at('linus'))]]);
    expect(listKinds()).toEqual(['remove']);
  },
);

test.each(
  platforms.flatMap((platform) => resting.map(([place, rest]) => ({ platform, place, rest }))),
)(
  'somebody who only misses a tick stays in $platform ($place), and is not sent again',
  async ({ place, platform, rest }) => {
    const audience = await createFinished([dated, mail('ada')], { platform });
    await query('delete from audience_permissions where audience_id = $1', [audience.audienceId]);
    await rest(audience);

    await passDays(audience);

    expect(listKinds()).toEqual([]);
    expect(audience.readPeople()).toEqual([hashEmails([at('dated'), at('ada')])]);
    if (place === 'a paused audience') {
      for (const kind of ['us_notice', 'google_first_party'] as const) {
        await audience.tick({ kind });
      }
      await audience.tick({ kind: 'agreement', answers: [agreed.ads_agreement] });
      await resumeAudience(database, audience);
      await sync(audience.targetId);
      expect(listKinds()).toEqual([]);
    }
  },
);

test.each(['before its records are gone', 'after its records are gone'])(
  'everybody of a deleted list leaves after 30 days, %s',
  async (when) => {
    const audience = await createFinished([dated, mail('ada')]);
    await addByWorkflow(audience, mail('added'));
    await audience.request();
    await sync(audience.targetId);
    await deletingList(audience);

    await passDays(audience, 29);
    expect(listKinds()).toEqual([]);
    expect(audience.readPeople()[0]).toHaveLength(3);

    if (when === 'after its records are gone') {
      await purgeLists(database, { before: new Date(Date.now() + day) });
    }
    await passDays(audience, 2);
    expect(audience.readPeople()).toEqual([[hash(at('added'))]]);
    expect(await audience.readTargetRow()).toMatchObject({ removed_at: null });
  },
);

test.each(places)(
  'signed out, the page counts three people who leave first (%s)',
  async (place, rest) => {
    const leads = ['one', 'two', 'three', 'four'].map((name) => ({ ...mail(name), ...agreed }));
    const audience = await createFinished([...leads, { ...mail('ada'), ...agreed }]);
    await addByWorkflow(audience, mail('new'));
    await rest(audience);
    await signOut(audience);
    for (const index of [0, 1, 2]) {
      await audience.leads.setField(index, 'country', 'Egypt');
    }

    await passDays(audience);

    expect(fake.requests).toEqual([]);
    expect(await countLeaving(audience)).toEqual([3]);
    expect(audience.readPeople()[0]).toHaveLength(5);
    await setLastCheck(audience, 2 * minute);
    expect(await askJob(audience)).toBe(0);

    await signIn(audience);
    fake.requests.length = 0;
    await sync(audience.targetId);

    const isRunning = place === 'a running audience';
    expect(listKinds()).toEqual(isRunning ? ['remove', 'add'] : ['remove']);
    const [first] = listSends();
    expect(
      ['one', 'two', 'three'].filter((name) => first?.body.includes(hash(at(name)))),
    ).toHaveLength(3);
    expect(await countLeaving(audience)).toEqual([0]);
    const people = ['four', 'ada', ...(isRunning ? ['new'] : [])];
    expect(audience.readPeople()).toEqual([hashEmails(people.map(at))]);
  },
);

test('a sign-in whose signal was lost is followed by the next job', async () => {
  const audience = await createFinished([mail('one'), mail('ada')]);
  await pausing(audience);
  await signOut(audience);
  await audience.leads.setDeleted(0, true);
  await passDays(audience);
  await setLastCheck(audience, 2 * minute);
  expect(await askJob(audience)).toBe(0);

  await signIn(audience);
  expect(await askJob(audience)).toBe(1);
  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
  await setLastCheck(audience, 2 * minute);
  expect(await askJob(audience)).toBe(0);
});

test('people whom an interrupted sync wanted to take out leave while it is paused', async () => {
  const audience = await createFinished([mail('gone'), mail('ada')]);
  await audience.leads.setDeleted(0, true);
  await addByWorkflow(audience, mail('new'));
  await audience.request();
  fake.requests.length = 0;

  await sync(audience.targetId, {
    change: (activities) => ({
      planAudienceSync: async (request) => {
        const plan = await activities.planAudienceSync(request);
        await pausing(audience);
        return plan;
      },
    }),
  });

  expect(listKinds()).toEqual(['remove']);
  expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
  await resumeAudience(database, audience);
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([hashEmails([at('ada'), at('new')])]);
});

test.each(resting)(
  'a platform that refuses to take somebody out is asked again every day (%s)',
  async (_, rest) => {
    const audience = await createFinished([mail('gone'), mail('ada')], { platform: 'linkedin' });
    await audience.leads.setDeleted(0, true);
    await rest(audience);
    const refuse = () => {
      const body = { elements: [{ status: 400 }] };
      fake.interrupt({ platform: 'linkedin', path: /users/, answer: { status: 200, body } });
    };
    for (let days = 0; days < 2; days += 1) {
      refuse();
      await passDays(audience);
      expect(listKinds()).toEqual(['remove']);
      expect(await countLeaving(audience)).toEqual([1]);
    }

    await passDays(audience);

    expect(listKinds()).toEqual(['remove']);
    expect(await countLeaving(audience)).toEqual([0]);
    expect(audience.readPeople()).toEqual([[hash(at('ada'))]]);
  },
);

async function indexAll() {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}

test.each([true, false])(
  'the hidden country of a deleted saved search still counts, or the person leaves (live: %s)',
  async (isLive) => {
    const audience = await createFinished([mail('hidden'), mail('ada')]);
    const { audienceId, workspaceId } = audience;
    await indexAll();
    const saved = await createLeadList(database, {
      ...{ workspaceId, requestId: randomUUID(), name: `Americans ${randomUUID()}`, isLive },
      rules: {
        ...({ kind: 'group', id: 'all', match: 'all' } as const),
        rules: [{ kind: 'rule', id: 'us', field: 'country', operator: 'any_of', values: ['US'] }],
      },
    });
    const sheetId = 'listId' in saved ? saved.listId : '';
    await indexAll();
    await query('update audiences set sheet_id = $2 where id = $1', [audienceId, sheetId]);
    await audience.request();
    await sync(audience.targetId);
    expect(audience.readPeople()[0]).toHaveLength(2);

    await createSynced({
      ...{ platform: 'meta', workspaceId },
      leads: [{ ...mail('hidden'), country: 'Egypt' }],
    });
    await deleteList(database, { workspaceId, sheetId });
    await indexAll();
    await passDays(audience);

    expect(audience.readPeople()).toEqual([isLive ? [hash(at('ada'))] : []]);
  },
);

test('a paused audience is checked once a day, and not again right after', async () => {
  const audience = await createFinished([mail('ada')]);
  await pausing(audience);

  await setLastCheck(audience, 22 * 60 * minute);
  expect(await askJob(audience)).toBe(0);
  await setLastCheck(audience, 23 * 60 * minute);
  expect(await askJob(audience)).toBe(1);
  await sync(audience.targetId);
  expect(await askJob(audience)).toBe(0);
  expect(await audience.listSyncs()).toHaveLength(1);
});

test('a first try of planning that wakes up late changes nothing for the sync after it', async () => {
  const audience = await createFinished([mail('one'), mail('ada')]);
  await pausing(audience);
  const results: string[] = [];

  await passDays(audience, 1, {
    change: (activities) => ({
      planRemovals: async (request) => {
        const blocker = await database.$client.connect();
        await blocker.query('begin');
        await blocker.query('lock table audience_members in access exclusive mode');
        const first = activities.planRemovals(request);
        await pause(1500);
        const second = activities.planRemovals(request);
        await pause(1500);
        await blocker.query('commit');
        blocker.release();
        results.push((await first).status, (await second).status);
        return second;
      },
    }),
  });

  expect(results).toEqual(['stopped', 'planned']);
  expect(audience.readPeople()[0]).toHaveLength(2);
});

test('additions without an answer stay, and nobody is added while the audience is paused', async () => {
  const audience = await createFinished([mail('ada'), mail('grace')]);
  await query(
    `update audience_members set state = 'pending_add', sent_at = null where target_id = $1`,
    [audience.targetId],
  );
  await pausing(audience);

  await passDays(audience);

  expect(listKinds()).toEqual([]);
  expect(audience.readPeople()[0]).toHaveLength(2);
  await resumeAudience(database, audience);
  await sync(audience.targetId);
  expect(listKinds()).toEqual(['add']);
});

test('no audience is made or renamed by taking people out', async () => {
  const fresh = await createSynced({ platform: 'meta', leads: [mail('ada')] });
  await pausing(fresh);
  expect(await passDays(fresh)).toBeUndefined();
  await sync(fresh.targetId);
  expect(fresh.readPeople()).toEqual([]);

  const renamed = await createFinished([mail('gone'), mail('ada')]);
  await query(`update audiences set name = name || ' 2' where id = $1`, [renamed.audienceId]);
  await pausing(renamed);
  await renamed.leads.setDeleted(0, true);
  await passDays(renamed);
  expect(fake.requests.map(({ path }) => path).filter((path) => !path.includes('users'))).toEqual(
    [],
  );
});

test('Temporal never hears who is taken out', async () => {
  const audience = await createFinished([mail('gone'), mail('ada')]);
  await pausing(audience);
  await audience.leads.setDeleted(0, true);

  const history = await readHistory((await passDays(audience)) ?? '');

  expect(listKinds()).toEqual(['remove']);
  for (const secret of ['shop.example', hash(at('gone')), hash(at('ada'))]) {
    expect(history).not.toContain(secret);
  }
});
