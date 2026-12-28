import { sampleStores } from '@swift-wing/enrichment/fake-treg';
import { expect, test } from 'vitest';
import { createCheckSite } from './create-check-site.ts';

test('answers from the sample stores while sample data is on', async () => {
  const checkSite = createCheckSite('sample', {});
  const store = sampleStores.find(({ state }) => state === 'live');

  expect(await checkSite(store?.domain ?? '')).toMatchObject({
    state: 'live',
    technologies: store?.technologies,
  });
  expect(await checkSite('unknown.example')).toMatchObject({ state: 'blocked' });
});
