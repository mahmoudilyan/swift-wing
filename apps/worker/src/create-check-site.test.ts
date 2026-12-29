import { createDatabase, migrateDatabase } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { sampleStores } from '@swift-wing/enrichment/fake-treg';
import { afterAll, expect, test } from 'vitest';
import { createCheckSite } from './create-check-site.ts';

const address = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
await migrateDatabase(address);
const { close, database } = createDatabase(address, console.error);
afterAll(close);

const open = (environment = {}) => createCheckSite('sample', { database, environment });

test('answers from the sample stores while sample data is on', async () => {
  const checkSite = open();
  const store = sampleStores.find(({ state }) => state === 'live');

  expect(await checkSite(store?.domain ?? '')).toMatchObject({
    state: 'live',
    technologies: store?.technologies,
  });
  expect(await checkSite('unknown.example')).toMatchObject({ state: 'blocked' });
});

test('keeps the pace the server owner chose', async () => {
  const [first, second] = sampleStores.filter(({ technologies }) =>
    technologies.includes('youcan'),
  );
  expect(await open()(first?.domain ?? '')).toMatchObject({ state: 'live' });
  expect(await open()(second?.domain ?? '')).toMatchObject({ state: 'waiting', isPaused: false });
  expect(await open()(first?.domain ?? '')).toMatchObject({ state: 'live' });
  expect(() => open({ STORE_PACE_SECONDS: '0' })).toThrow('STORE_PACE_SECONDS');
});
