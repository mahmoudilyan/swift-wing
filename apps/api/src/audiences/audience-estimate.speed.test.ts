import { addFoundPeople, addOwnPeople, addSavedSearch } from '@swift-wing/database-testing';
import { estimateSchema } from '@swift-wing/shared';
import { beforeAll, expect, test } from 'vitest';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace } from '../../tests/open-ads-api.ts';

const { openWorkspace, query } = await openAdsApi();
const platforms = ['linkedin', 'meta', 'google_ads'];
const lists = { own: '', found: '', saved: '', answers: '' };
let workspace: AdsWorkspace;

beforeAll(async () => {
  workspace = await openWorkspace();
  const { createList, workspaceId } = workspace;
  lists.own = await createList([]);
  await addOwnPeople(query, { sheetId: lists.own });
  lists.answers = await createList([], 'Agreed');
  await addOwnPeople(query, { sheetId: lists.answers });
  await query(
    `with keys as (select jsonb_object_agg(field, key::text) as of from sheet_columns
       where sheet_id = $1 and field is not null)
     update sheet_rows set values = values || jsonb_build_object(of->>'country', 'Germany',
       of->>'agreed_to_ads_on', '2026-04-03', of->>'ads_agreement',
       case when position % 10 = 0 then 'Tick box in our plugin'
         else rpad('Form of shop ' || position || ' ', 300, 'x') end)
     from keys where sheet_id = $1`,
    [lists.answers],
  );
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

test('counts 50,000 leads with 45,000 different answers within two seconds', async () => {
  const measured = [await measure(lists.answers)];
  for (let round = 1; round < 5; round += 1) {
    measured.push(await measure(lists.answers));
  }

  expect(Math.min(...measured.map(({ duration }) => duration))).toBeLessThan(2000);
  const needs = measured[0]?.counted.needs;
  expect(needs?.answers).toHaveLength(500);
  expect(needs?.answers[0]).toMatchObject({ how: 'Tick box in our plugin', count: 5000 });
  expect(needs?.otherAnswers).toBe(45_000 - 499);
});

test('leaves out everybody Swiftwing found the details of', async () => {
  const { counted } = await measure(lists.found);

  expect(counted.leadCount).toBe(100_000);
  expect(counted.platforms.map(({ upTo }) => upTo)).toEqual([100_000, 0, 0]);
});
