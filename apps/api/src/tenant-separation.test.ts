import { beforeAll, describe, expect, it } from 'vitest';
import { openTenants } from '../tests/open-tenants.ts';
import type { Person, Tenant } from '../tests/open-tenants.ts';
import { openMixedCases, openRouteCases } from '../tests/route-cases.ts';
import type { RouteCase } from '../tests/route-cases.ts';

const { ask, openTenant, readRows, routes } = await openTenants();
let owner: Tenant;
let stranger: Tenant;

beforeAll(async () => {
  owner = await openTenant('kestrel');
  stranger = await openTenant('osprey');
});

const ids = ({ openSignIn, ...tenant }: Tenant) => [
  ...Object.values(tenant).filter((value) => typeof value === 'string'),
  openSignIn.signInId,
];

async function askAll(person: Person | null, cases: RouteCase[]) {
  const answers = [];
  for (const { body, method, path, route } of cases) {
    answers.push({ route, ...(await ask(person, method, path, body)) });
  }
  return answers;
}

const statuses = (answers: { route: string; status: number }[]) =>
  answers.map(({ route, status }) => `${route} ${String(status)}`);

describe('every route of the API', () => {
  it('is part of this table', () => {
    const named = openRouteCases(owner).map(({ route }) => route);
    expect(named.toSorted()).toEqual([...new Set(routes)].toSorted());
  });

  it('asks for a session', async () => {
    const cases = openRouteCases(owner).filter(({ route }) => route !== 'POST /webhooks/stripe');
    expect(statuses(await askAll(null, cases))).toEqual(cases.map(({ route }) => `${route} 401`));
  });

  it('asks for a workspace', async () => {
    const cases = openRouteCases(owner).filter(({ needsNoWorkspace }) => !needsNoWorkspace);
    expect(statuses(await askAll({ userId: 'user_kestrel' }, cases))).toEqual(
      cases.map(({ route }) => `${route} 403`),
    );
  });

  it('refuses members what only admins may do', async () => {
    const cases = openRouteCases(owner).filter(({ isAdminOnly }) => isAdminOnly);
    const member = { ...owner.person, role: 'member' } as const;
    const settings = { name: 'Taken', runLimitMicros: 1000, leadLimitMicros: null };
    const answers = await askAll(member, [
      ...cases,
      {
        ...{ route: 'PATCH /workspace/settings', method: 'PATCH', path: '/workspace/settings' },
        body: { workspace: settings },
      },
    ]);
    expect(answers.filter(({ status }) => status !== 403)).toEqual([]);
    expect(cases.length).toBeGreaterThan(8);
  });

  it('keeps the data of one workspace from another', async () => {
    const before = await readRows();
    const cases = [...openMixedCases(owner, stranger), ...openRouteCases(owner)];
    const answers = await askAll(stranger.person, cases);

    expect(statuses(answers)).toEqual(
      cases.map(({ route, stranger: status = 404 }) => `${route} ${String(status)}`),
    );
    const secrets = ids(owner);
    for (const { route, text } of answers) {
      expect(
        secrets.filter((secret) => text.includes(secret)),
        `${route} ${text}`,
      ).toEqual([]);
    }
    const isOfOwner = (row: string) =>
      secrets.some((secret) => row.includes(secret)) && !row.includes(stranger.workspaceId);
    expect((await readRows()).filter(isOfOwner)).toEqual(before.filter(isOfOwner));
  });

  it('finds everything named here for its own workspace', async () => {
    const cases = openRouteCases(owner);
    const answers = await askAll(owner.person, cases);
    expect(statuses(answers)).toEqual(
      cases.map(({ route, owner: status = 200 }) => `${route} ${String(status)}`),
    );
  });
});
