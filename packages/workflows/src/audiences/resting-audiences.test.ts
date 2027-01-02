import { addToDoNotContact, deleteAudience, resumeAudience } from '@swift-wing/database';
import type { AdPlatform } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { agreed, hash, hashEmails } from '../../tests/open-audiences.ts';
import { at, day, mail, minute, openRestingAudiences } from '../../tests/open-resting-audiences.ts';
import type { RestingAudience } from '../../tests/open-resting-audiences.ts';

const audiences = await openRestingAudiences();
const { askJob, clock, createFinished, database, fake, indexAll, listKinds, listSends } = audiences;
const { passDays, pausing, query, readTarget, resting, run, signalWithStart, sync } = audiences;

type Change = (audience: RestingAudience) => Promise<unknown>;

const german = { country: 'Germany', ...agreed };
const platforms: readonly AdPlatform[] = ['meta', 'linkedin', 'google_ads'];
const hashesOf = (names: readonly string[]) => hashEmails(names.map(at));

const optingOut: Change = ({ workspaceId }) =>
  addToDoNotContact(database, { workspaceId, leadKeys: [{ kind: 'email', key: at('one') }] });

test.each<[string, Change]>([
  ['whose date was deleted', ({ leads }) => leads.setField(0, 'agreed_to_ads_on', '')],
  ['whose answer was deleted', ({ leads }) => leads.setField(0, 'ads_agreement', '')],
  ['whose lead was deleted', ({ leads }) => leads.setDeleted(0, true)],
  ['whose email changed', ({ leads }) => leads.setEmail(0, at('fresh'))],
  ['whose email was found', ({ leads }) => leads.setFound(0, 'work_email')],
  ['whose country changed', ({ leads }) => leads.setField(0, 'country', 'Egypt')],
  ['on do not contact', optingOut],
])('somebody %s leaves after the live saved search was deleted', async (_, change) => {
  const people = ['one', 'two'].map((name) => ({ ...mail(name), ...german }));
  const audience = await createFinished(people);
  const saved = await audiences.followSavedSearch(audience, { country: 'DE', isLive: true });
  expect(audience.readPeople()).toEqual([hashesOf(['one', 'two'])]);

  await audiences.deletingList(saved);
  await change(audience);
  await indexAll();
  await passDays(audience);

  expect(audience.readPeople()).toEqual([hashesOf(['two'])]);
  expect(listKinds()).toEqual(['remove']);
  await passDays(audience, 27);
  expect(audience.readPeople()).toEqual([hashesOf(['two'])]);
});

test('everybody leaves when the list behind a deleted live saved search is deleted too', async () => {
  const audience = await createFinished([{ ...mail('one'), ...german }]);
  const saved = await audiences.followSavedSearch(audience, { country: 'DE', isLive: true });
  await audiences.deletingList(saved);
  await audiences.deletingList(audience);

  await passDays(audience);

  expect(audience.readPeople()).toEqual([[]]);
});

const setCountries =
  (countries: readonly string[]): Change =>
  ({ workspaceId }) =>
    audiences.saveCountries(workspaceId, countries);
const changes: readonly [string, Change][] = [
  ['a stricter country of the company', setCountries(['US', 'DE'])],
  [
    'no countries of the company',
    ({ workspaceId }) =>
      query('delete from company_countries where workspace_id = $1', [workspaceId]),
  ],
  ['a deleted answer', ({ leads }) => leads.setField(0, 'ads_agreement', '')],
  ['details that became found', ({ leads }) => leads.setFound(0, 'work_email')],
  ['do not contact', optingOut],
];

test.each(
  changes.flatMap(([cause, change]) =>
    resting.flatMap(([place, rest]) =>
      platforms.map((platform) => ({ cause, change, place, platform, rest })),
    ),
  ),
)('$cause takes people out of $place at $platform', async ({ cause, change, platform, rest }) => {
  const isCompany = cause.includes('company');
  const audience = await createFinished(
    [
      { ...mail('one'), ...(isCompany ? {} : german) },
      { ...mail('two'), ...german },
    ],
    { platform },
  );
  await rest(audience);
  await change(audience);

  await passDays(audience);

  expect(audience.readPeople()).toEqual([hashesOf(['two'])]);
  expect(listKinds()).toEqual(['remove']);
});

const deletingAudience: Change = ({ audienceId, workspaceId }) =>
  deleteAudience(database, { workspaceId, audienceId, at: new Date() });
const untickingPlatform: Change = ({ targetId }) =>
  query('update audience_targets set removed_at = now() where id = $1', [targetId]);

test.each([
  ['a deleted audience', deletingAudience],
  ['a platform that was taken out of the settings', untickingPlatform],
] as const)('an ad keeps %s, and people still leave it', async (_, takeAway) => {
  const names = ['one', 'two', 'three'];
  const audience = await createFinished(names.map((name) => ({ ...mail(name), ...german })));
  const [made] = fake
    .listAudiences('meta')
    .filter(({ reference }) => reference.includes(audience.targetId));
  fake.setInUse('meta', made?.id ?? '', true);
  await takeAway(audience);
  await run('audienceRemove', audience.targetId);
  expect(await readTarget(audience)).toMatchObject({ state: 'failed', failure: 'in_use' });

  await optingOut(audience);
  clock.aheadMs = 2 * minute;
  expect(await askJob(audience)).toBe(1);
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([hashesOf(['two', 'three'])]);

  await audience.leads.setField(1, 'agreed_to_ads_on', '');
  await audience.leads.setEmail(2, at('three'));
  await passDays(audience);

  expect(audience.readPeople()).toEqual([hashesOf(['three'])]);
  expect(listKinds()).toEqual(['remove']);
  expect(await readTarget(audience)).toMatchObject({ state: 'failed', failure: 'in_use' });
  expect(await passDays(audience)).toBeDefined();
  expect(listKinds()).toEqual([]);
});

test.each(resting)(
  'a platform that refuses access is asked again every hour, and the page says why (%s)',
  async (_, rest) => {
    const audience = await createFinished([mail('one'), mail('two')]);
    await audience.leads.setDeleted(0, true);
    await rest(audience);
    const body = { error: { code: 200, message: 'No permission', type: 'OAuthException' } };
    fake.interrupt({
      ...{ platform: 'meta', path: /users/, times: 2 },
      answer: { status: 403, body },
    });

    await passDays(audience);
    expect(listKinds()).toEqual(['remove']);
    expect(await readTarget(audience)).toMatchObject({
      leavingCount: 1,
      failure: 'no_permission',
    });
    const notices = 'select id from notices where workspace_id = $1';
    expect(await query(notices, [audience.workspaceId])).toEqual([]);

    await audiences.setLastCheck(audience, 50 * minute);
    expect(await askJob(audience)).toBe(0);
    await audiences.setLastCheck(audience, 61 * minute);
    expect(await askJob(audience)).toBe(1);
    await sync(audience.targetId);
    expect(audience.readPeople()[0]).toHaveLength(2);

    await sync(audience.targetId);
    expect(audience.readPeople()).toEqual([hashesOf(['two'])]);
    expect(await readTarget(audience)).toMatchObject({ leavingCount: 0, failure: null });
  },
);

test('signals of the minute jobs do not keep a refused run alive', async () => {
  const audience = await createFinished([mail('one'), mail('two')]);
  await audience.leads.setDeleted(0, true);
  await pausing(audience);
  const answer = { status: 403, body: { error: { code: 200 } } };
  fake.interrupt({ platform: 'meta', path: /users/, times: 20, answer });
  clock.aheadMs += day;
  expect(await askJob(audience)).toBe(1);

  await audiences.withWorker(async (client) => {
    const handle = await client.workflow.start('audienceSync', {
      workflowId: `refused-${audience.targetId}`,
      taskQueue: 'audiences',
      args: [audience.targetId],
    });
    for (let signals = 0; signals < 5; signals += 1) {
      await handle.signal('requested', false);
    }
    await handle.result();
  });

  expect(listKinds()).toEqual(['remove']);
});

async function createMatched(names: readonly string[], matchedCount: number) {
  const audience = await createFinished(names.map(mail));
  const [made] = fake
    .listAudiences('meta')
    .filter(({ reference }) => reference.includes(audience.targetId));
  const match = async (count: number) => {
    fake.setResult('meta', made?.id ?? '', { status: 'ready', matchedCount: count });
    clock.aheadMs += day;
    await run('audienceResult', audience.targetId);
  };
  await match(matchedCount);
  expect(await readTarget(audience)).toMatchObject({ matched: { count: matchedCount } });
  return { audience, match };
}

test('the page shows nobody after everybody left a paused audience', async () => {
  const { audience } = await createMatched(['one', 'two', 'three', 'four'], 4);
  await pausing(audience);
  for (const index of [0, 1, 2, 3]) {
    await audience.leads.setDeleted(index, true);
  }
  await passDays(audience);

  expect(audience.readPeople()).toEqual([[]]);
  expect(await readTarget(audience)).toMatchObject({
    ...{ state: 'paused', leadCount: 0, leavingCount: 0 },
    matched: { count: 0, isExact: true },
  });
});

test('the page shows nobody 30 days after the list was deleted', async () => {
  const { audience } = await createMatched(['one', 'two'], 2);
  await audiences.deletingList(audience);
  await passDays(audience, 31);

  expect(audience.readPeople()).toEqual([[]]);
  expect(await readTarget(audience)).toMatchObject({
    ...{ state: 'list_deleted', leadCount: 0, leavingCount: 0 },
    matched: { count: 0, isExact: true },
  });
});

test('the platform is asked for a new count after some people left', async () => {
  const { audience, match } = await createMatched(['one', 'two', 'three', 'four'], 4);
  await pausing(audience);
  await audience.leads.setDeleted(0, true);
  await passDays(audience);

  expect(await readTarget(audience)).toMatchObject({ leadCount: 3, matched: { count: 3 } });
  const signalled: unknown[][] = signalWithStart.mock.calls;
  expect(signalled.map(([workflow]) => workflow)).toContain('audienceResult');
  await match(2);
  expect(await readTarget(audience)).toMatchObject({ leadCount: 3, matched: { count: 2 } });
});

test('an audience that ran out while it was paused is filled again after that', async () => {
  const { audience } = await createMatched(['one', 'two', 'three'], 3);
  await pausing(audience);
  await audience.leads.setDeleted(0, true);
  await passDays(audience);
  const [made] = fake
    .listAudiences('meta')
    .filter(({ reference }) => reference.includes(audience.targetId));
  fake.deleteAudience('meta', made?.id ?? '');
  clock.aheadMs += day;
  await run('audienceResult', audience.targetId);
  await passDays(audience);
  expect(fake.requests).toEqual([]);

  await resumeAudience(database, audience);
  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([hashesOf(['two', 'three'])]);
});

test('a changed list is counted again while the platform is signed out', async () => {
  const audience = await createFinished(['one', 'two', 'three'].map(mail));
  await audiences.signOut(audience);
  clock.aheadMs = 2 * minute;
  expect(await askJob(audience)).toBe(1);
  await sync(audience.targetId);
  expect(await readTarget(audience)).toMatchObject({ leavingCount: 0 });

  await audience.leads.setField(0, 'country', 'Egypt');
  await indexAll();
  clock.aheadMs = 14 * minute;
  expect(await askJob(audience)).toBe(0);
  clock.aheadMs = 16 * minute;
  expect(await askJob(audience)).toBe(1);
  await sync(audience.targetId);

  expect(await readTarget(audience)).toMatchObject({ leavingCount: 1 });
  expect(listKinds()).toEqual([]);
});

test('people of a batch that a signed-out platform refused do not count as sent', async () => {
  const audience = await createFinished(['one', 'two', 'three'].map(mail));
  for (const index of [1, 2]) {
    await audience.leads.setDeleted(index, true);
  }
  await audience.request();
  await sync(audience.targetId);
  for (const index of [1, 2]) {
    await audience.leads.setDeleted(index, false);
  }
  await audience.request();
  fake.signOut('meta');
  await sync(audience.targetId);
  for (const index of [1, 2]) {
    await audience.leads.setDeleted(index, true);
  }
  await passDays(audience);

  expect(audience.readPeople()).toEqual([hashesOf(['one'])]);
  expect(await readTarget(audience)).toMatchObject({ state: 'signed_out', leavingCount: 0 });
});

test('a try without an answer before the sign-out still counts as sent', async () => {
  const audience = await createFinished([mail('one')]);
  await audience.leads.setEmail(0, at('fresh'));
  await audience.request();
  fake.interrupt({
    ...{ platform: 'meta', path: /users/, method: 'POST' },
    ...{ answer: 'connection_lost', isChangeMade: true },
  });
  fake.interrupt({
    ...{ platform: 'meta', path: /users/, method: 'POST' },
    answer: { status: 400, body: { error: { code: 190 } } },
  });
  await sync(audience.targetId);
  await audience.leads.setDeleted(0, true);
  await passDays(audience);

  expect(audience.readPeople()).toEqual([hashesOf(['fresh'])]);
  expect(await readTarget(audience)).toMatchObject({ state: 'signed_out', leavingCount: 1 });
});

test('somebody who shares a name with a person who leaves stays at LinkedIn', async () => {
  const same = { name: 'Ada Lee', company: 'Kestrel' };
  const leads = [{ ...mail('one'), ...same }, { ...mail('two'), ...same }, mail('three')];
  const match = { name: true, email: true, phone: false };
  const audience = await createFinished(leads, { platform: 'linkedin', match });
  const people = audience.readPeople()[0] ?? [];
  await pausing(audience);
  await audience.leads.setDeleted(0, true);
  await passDays(audience);

  expect(listKinds()).toEqual(['remove']);
  expect(listSends()[0]?.body).not.toContain('Lee');
  expect(audience.readPeople()).toEqual([people.filter((person) => person !== hash(at('one')))]);

  await audience.leads.setDeleted(1, true);
  await passDays(audience);
  expect(listSends()[0]?.body).toContain('Lee');
  expect(audience.readPeople()).toEqual([[hash(at('three'))]]);

  await resumeAudience(database, audience);
  await sync(audience.targetId);
  expect(listKinds()).toEqual(['remove']);
});
