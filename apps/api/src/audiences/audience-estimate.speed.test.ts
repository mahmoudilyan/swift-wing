import { addFoundPeople, addOwnPeople, addSavedSearch } from '@swift-wing/database-testing';
import { estimateSchema } from '@swift-wing/shared';
import { beforeAll, expect, test } from 'vitest';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace } from '../../tests/open-ads-api.ts';

const { openWorkspace, query } = await openAdsApi();
const platforms = ['linkedin', 'meta', 'google_ads'];
const lists = { own: '', found: '', saved: '' };
let workspace: AdsWorkspace;

beforeAll(async () => {
  workspace = await openWorkspace();
  const { createList, workspaceId } = workspace;
  lists.own = await createList([]);
  await addOwnPeople(query, { sheetId: lists.own });
  lists.found = await addFoundPeople(query, workspaceId);
  lists.saved = await addSavedSearch(query, { workspaceId, foundSheetId: lists.found });
});

async function measure(listId: string) {
  const startedAt = performance.now();
  const { body } = await workspace.send('POST', '/audiences/estimate', {
    listId,
    platforms,
    match: { name: true, email: true, phone: true },
  });
  return { duration: performance.now() - startedAt, counted: estimateSchema.parse(body) };
}

test.each(['own', 'saved'] as const)(
  'counts 50,000 leads of the %s list within two seconds next to 100,000 found emails and phones',
  async (list) => {
    const { counted, duration } = await measure(lists[list]);
    const durations = [duration];
    for (let round = 1; round < 5; round += 1) {
      durations.push((await measure(lists[list])).duration);
    }

    expect(Math.min(...durations)).toBeLessThan(2000);
    expect(counted.leadCount).toBe(50_000);
    expect(counted.platforms.map(({ upTo }) => upTo)).toEqual([50_000, 50_000, 50_000]);
  },
);

test('leaves out everybody Swiftwing found the details of', async () => {
  const { counted } = await measure(lists.found);

  expect(counted.leadCount).toBe(100_000);
  expect(counted.platforms.map(({ upTo }) => upTo)).toEqual([100_000, 0, 0]);
});
