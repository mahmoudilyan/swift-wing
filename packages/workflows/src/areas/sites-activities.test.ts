import { randomUUID } from 'node:crypto';
import { countMessage, createSite, deleteSite, listSites, storeVisit } from '@swift-wing/database';
import { expect, test } from 'vitest';
import { createWorkspace, openDatabase } from '../../tests/open-lists.ts';
import { createSitesActivities } from './sites-activities.ts';

const database = await openDatabase();
const dayMs = 24 * 60 * 60 * 1000;
const at = new Date();

async function purge(days: number) {
  const { maintenance = {}, purge: jobs = {} } = createSitesActivities({
    checkSite: () => Promise.reject(new Error('No website may be read')),
    database,
    dataSource: { mode: 'off' },
    environment: {},
    log: () => undefined,
    now: () => new Date(at.getTime() + days * dayMs),
    readCareers: () => Promise.reject(new Error('No website may be read')),
    signalDailyLimitMicros: 0,
    signalWithStart: () => Promise.resolve(true),
  });
  for (const job of Object.values({ ...maintenance, ...jobs })) {
    await job();
  }
}

async function count(table: 'collect_counters' | 'site_events' | 'site_visitors' | 'sites') {
  const { rowCount } = await database.$client.query(`select 1 from ${table}`);
  return rowCount;
}

test('forgets unnamed visits after 30 days, named ones after 90, and a deleted site the next day', async () => {
  const workspaceId = await createWorkspace(database);
  const site = { domain: 'shop.example', consent: 'always' } as const;
  const created = await createSite(database, { workspaceId, userId: 'user_1', ...site });
  if (created.status !== 'created') {
    throw new Error(created.status);
  }
  const { siteId } = created;
  const visit = async (email?: string) => {
    const visitorId = randomUUID();
    await countMessage(database, { siteId, visitorId, at, events: 1 });
    await storeVisit(database, {
      ...{ workspaceId, siteId, visitorId, at },
      events: [
        {
          ...{ id: randomUUID(), kind: 'page', path: '/', title: '', referrer: '' },
          at: at.toISOString(),
        },
        ...(email === undefined ? [] : [{ id: randomUUID(), kind: 'identify' as const, email }]),
      ],
    });
  };
  await visit();
  await visit('sara@acme.example');

  await purge(1 / 24);
  expect(await count('collect_counters')).toBe(1);

  await purge(29);
  expect(await count('site_visitors')).toBe(2);
  expect(await count('collect_counters')).toBe(1);

  await purge(31);
  expect(await count('site_visitors')).toBe(1);
  expect(await count('site_events')).toBe(2);

  await purge(91);
  expect(await count('site_visitors')).toBe(0);
  expect(await count('collect_counters')).toBe(0);
  expect(await listSites(database, { workspaceId, at })).toHaveLength(1);

  await deleteSite(database, { workspaceId, siteId, at });
  await purge(1);
  expect(await count('sites')).toBe(0);
});
