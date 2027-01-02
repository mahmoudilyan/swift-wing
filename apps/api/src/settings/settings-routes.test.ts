import { settingsSchema, sitesSchema } from '@swift-wing/shared';
import { beforeEach, expect, test } from 'vitest';
import { startBillingServer } from '../../tests/billing-server.ts';

const { ask, clock, database, directory, fake } = await startBillingServer();
const admin = { organizationId: 'org_settings' };
const member = { ...admin, role: 'member', userId: 'user_member' } as const;
const url = '/workspace/settings';
const workspace = { name: 'Kestrel Robotics', runLimitMicros: 500_000, leadLimitMicros: 100_000 };
const emails = {
  runFinished: false,
  runPaused: true,
  failure: true,
  lowCredits: true,
  firstVisit: true,
};

beforeEach(() => {
  directory.findEmail.mockResolvedValue('ada@example.com');
  directory.renameOrganization.mockReset();
  directory.renameOrganization.mockResolvedValue();
  fake.recover();
});

test('starts with the defaults', async () => {
  expect(settingsSchema.parse((await ask(admin, 'GET', url)).json())).toEqual({
    ...workspace,
    isAdmin: true,
    emails: { ...emails, isSetUp: true, address: 'ada@example.com' },
    companyCountries: null,
  });
  directory.findEmail.mockRejectedValueOnce(new Error('Clerk is down'));
  expect((await ask(member, 'GET', url)).json()).toMatchObject({
    isAdmin: false,
    emails: { address: null },
  });
});

test('saves the name in Clerk, here and in Stripe', async () => {
  await ask(admin, 'POST', '/billing/plan', {
    planKey: 'growth',
    prorationDate: null,
    amountDue: 14_900,
  });
  const change = {
    workspace: { ...workspace, name: '  Kestrel  ', leadLimitMicros: null },
    emails,
  };

  const saved = await ask(admin, 'PATCH', url, change);

  expect(saved.json()).toMatchObject({ name: 'Kestrel', leadLimitMicros: null });
  expect(directory.renameOrganization.mock.calls).toEqual([['org_settings', 'Kestrel']]);
  expect([...fake.store.customers.values()].map(({ name }) => name)).toEqual(['Kestrel']);

  await ask(admin, 'PATCH', url, { workspace: { ...workspace, name: 'Kestrel' } });
  expect(directory.renameOrganization).toHaveBeenCalledTimes(1);
});

test('changes nothing when Clerk fails, and still saves when Stripe fails', async () => {
  const before = (await ask(admin, 'GET', url)).json<object>();
  directory.renameOrganization.mockRejectedValueOnce(new Error('Clerk is down'));
  const change = { workspace: { ...workspace, name: 'New name', runLimitMicros: 1000 } };

  const failed = await ask(admin, 'PATCH', url, change);
  expect(failed.statusCode).toBe(502);
  expect(failed.json()).toEqual({
    error: 'We could not save the name. Nothing was changed.',
    code: 'clerk_unreachable',
  });
  expect((await ask(admin, 'GET', url)).json()).toEqual(before);

  fake.fail(/customers/, 'down');
  const saved = await ask(admin, 'PATCH', url, change);
  expect(saved.statusCode).toBe(200);
  expect(saved.json()).toMatchObject({ name: 'New name', runLimitMicros: 1000 });
});

test('a member saves their own emails and nothing else', async () => {
  const off = {
    runFinished: true,
    runPaused: false,
    failure: false,
    lowCredits: false,
    firstVisit: false,
  };
  const saved = await ask(member, 'PATCH', url, { emails: off });
  expect(saved.json()).toMatchObject({ emails: off });
  expect((await ask(admin, 'GET', url)).json()).toMatchObject({ emails });

  const readsEmail = async (person: typeof admin | typeof member) =>
    sitesSchema.parse((await ask(person, 'GET', '/sites')).json()).emailsFirstVisit;
  expect(await readsEmail(admin)).toBe(true);
  expect(await readsEmail(member)).toBe(false);

  const refused = await ask(member, 'PATCH', url, { workspace, emails });
  expect(refused.statusCode).toBe(403);
  expect((await ask(member, 'GET', url)).json()).toMatchObject({ emails: off });
});

test.each([
  ['a run limit of nothing', { ...workspace, runLimitMicros: 0 }],
  ['half a credit', { ...workspace, runLimitMicros: 1500 }],
  ['a run limit that is too large', { ...workspace, runLimitMicros: 1_000_001_000 }],
  ['no run limit', { ...workspace, runLimitMicros: null }],
  ['a lead limit that is too large', { ...workspace, leadLimitMicros: 10_001_000 }],
  ['an empty name', { ...workspace, name: '  ' }],
])('refuses %s', async (_name, broken) => {
  expect((await ask(admin, 'PATCH', url, { workspace: broken })).statusCode).toBe(400);
});

function saveCountries(
  person: Parameters<typeof ask>[0],
  countries: readonly string[],
  previous: readonly string[] | null = null,
) {
  return ask(person, 'PATCH', url, { companyCountries: { countries, previous } });
}

async function readAnswer(person: Parameters<typeof ask>[0]) {
  return settingsSchema.parse((await ask(person, 'GET', url)).json()).companyCountries;
}

test('a member gives the first answer, and only an admin changes it', async () => {
  const organizationId = 'org_countries';
  const somebody = { organizationId, role: 'member', userId: 'user_member' } as const;
  const boss = { organizationId, userId: 'user_boss' };
  expect(await readAnswer(somebody)).toBeNull();

  const first = await saveCountries(somebody, ['sa', 'DE']);
  expect(first.statusCode).toBe(200);
  const answer = {
    countries: ['DE', 'SA'],
    givenByName: 'Ada Lovelace',
    givenAt: clock.at.toISOString(),
  };
  expect(settingsSchema.parse(first.json())).toMatchObject({ companyCountries: answer });
  expect(await readAnswer(boss)).toEqual(answer);

  const refused = await saveCountries(somebody, ['US'], ['DE', 'SA']);
  expect(refused.statusCode).toBe(403);
  expect(refused.json()).toMatchObject({
    code: 'admin_only',
    error:
      'The countries of your company are already saved: Germany and Saudi Arabia. Only an admin can change them.',
  });
  expect(await readAnswer(boss)).toEqual(answer);

  const late = await saveCountries(boss, ['US']);
  expect(late.statusCode).toBe(409);
  expect(late.json()).toMatchObject({
    code: 'countries_changed',
    error:
      'Somebody else just saved these countries: Germany and Saudi Arabia. Look at them, then save again.',
  });
  expect((await saveCountries(boss, ['US'], ['DE', 'SA'])).statusCode).toBe(200);
  expect(await readAnswer(somebody)).toMatchObject({ countries: ['US'] });
  const { rows } = await database.$client.query(
    `select countries, given_by as "givenBy" from company_countries
     join workspaces on workspaces.id = workspace_id
     where clerk_organization_id = $1 order by company_countries.id`,
    [organizationId],
  );
  expect(rows).toEqual([
    { countries: ['DE', 'SA'], givenBy: 'user_member' },
    { countries: ['US'], givenBy: 'user_boss' },
  ]);
});

test('the countries are saved on their own, and never rename the workspace', async () => {
  const boss = { organizationId: 'org_apart' };
  const companyCountries = { countries: ['DE'], previous: null };
  const renamed = { ...workspace, name: 'Renamed' };

  for (const other of [{ workspace: renamed }, { emails }]) {
    const answer = await ask(boss, 'PATCH', url, { ...other, companyCountries });
    expect(answer.statusCode).toBe(400);
  }
  expect(await readAnswer(boss)).toBeNull();
  expect((await saveCountries(boss, ['DE'])).json()).toMatchObject({ name: 'Kestrel Robotics' });

  expect(directory.renameOrganization).not.toHaveBeenCalled();
});

test('the countries of one workspace stay out of another', async () => {
  await saveCountries({ organizationId: 'org_one' }, ['DE']);

  expect(await readAnswer({ organizationId: 'org_two' })).toBeNull();
  expect((await saveCountries({ organizationId: 'org_two' }, ['FR'])).statusCode).toBe(200);

  expect(await readAnswer({ organizationId: 'org_one' })).toMatchObject({ countries: ['DE'] });
});

test.each([[[]], [['XX']], [['Germany']]])('refuses %j as countries', async (countries) => {
  const boss = { organizationId: 'org_broken' };
  expect((await saveCountries(boss, countries)).statusCode).toBe(400);
  expect(await readAnswer(boss)).toBeNull();
});
