import { estimateSchema } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openAdsApi } from '../../tests/open-ads-api.ts';

const { openWorkspace, query } = await openAdsApi();

test('counts 50,000 leads within two seconds', async () => {
  const { createList, send } = await openWorkspace();
  const listId = await createList([]);
  const [columns] = await query<Record<'name' | 'company' | 'email' | 'phone' | 'country', string>>(
    `select max(key::text) filter (where field = 'name') as name,
       max(key::text) filter (where field = 'company') as company,
       max(key::text) filter (where field = 'work_email') as email,
       max(key::text) filter (where field = 'phone') as phone,
       max(key::text) filter (where field = 'country') as country
     from sheet_columns where sheet_id = $1`,
    [listId],
  );
  await query(
    `insert into sheet_rows (sheet_id, position, values)
     select $1::uuid, n, jsonb_build_object(
       $2::text, 'Person Number' || n, $3::text, 'Company ' || n, $4::text, 'person' || n || '@big.example',
       $5::text, '+49 30 ' || (1000000 + n), $6::text, 'Germany')
     from generate_series(1, 50000) n`,
    [listId, columns?.name, columns?.company, columns?.email, columns?.phone, columns?.country],
  );
  const durations: number[] = [];
  const measure = async () => {
    const startedAt = performance.now();
    const { body } = await send('POST', '/audiences/estimate', {
      listId,
      platforms: ['linkedin', 'meta', 'google_ads'],
      match: { name: true, email: true, phone: true },
    });
    durations.push(performance.now() - startedAt);
    return estimateSchema.parse(body);
  };

  const counted = await measure();
  for (let round = 1; round < 5; round += 1) {
    await measure();
  }

  expect(Math.min(...durations)).toBeLessThan(2000);
  expect(counted.leadCount).toBe(50_000);
  expect(counted.platforms.map(({ upTo }) => upTo)).toEqual([50_000, 50_000, 50_000]);
});
