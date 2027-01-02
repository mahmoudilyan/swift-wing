import {
  addFoundPeople,
  addOwnPeople,
  addSavedSearch,
  allowForSharedMachine,
} from '@swift-wing/database-testing';
import { estimateSchema } from '@swift-wing/shared';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace } from '../../tests/open-ads-api.ts';

const { openWorkspace, query } = await openAdsApi();
const platforms = ['linkedin', 'meta', 'google_ads'];
const lists = { own: '', found: '', saved: '' };
const plugin = 'Tick box in our plugin';
const arabic = 'وافق على الإعلانات في نموذج على موقعنا عند شراء التطبيق من متجر زد الإلكتروني';
const mixed = (text: string, form: string) =>
  `case when position % 10 = 0 then '${text}' else rpad('${form} ' || position || ' ', 300, '${form}') end`;
const few = (text: string) => `'${text} ' || (position % 5 + 1)`;
const answers = {
  'English, different': mixed(plugin, 'Form of shop'),
  'Arabic, different': mixed(arabic, 'نموذج على موقعنا'),
  'English, a few': few(plugin),
  'Arabic, a few': few(arabic),
  'two countries': few(arabic),
};
const countries: Record<string, string> = {
  'two countries': `case when position % 2 = 0 then 'Germany' else 'United States' end`,
};
const agreed: Record<string, string> = {};
let clerkOrganizationId = '';
let workspace: AdsWorkspace;

beforeAll(async () => {
  const opened = await openWorkspace();
  ({ clerkOrganizationId } = opened);
  const { createList, workspaceId } = opened;
  lists.own = await createList([]);
  await addOwnPeople(query, { sheetId: lists.own });
  for (const [name, answer] of Object.entries(answers)) {
    agreed[name] = await createList([], name);
    await query(
      `with keys as (select jsonb_object_agg(field, key::text) as of from sheet_columns
         where sheet_id = $1 and field is not null)
       insert into sheet_rows (sheet_id, position, values)
       select $1, position, values || jsonb_build_object(of->>'country', ${countries[name] ?? "'Germany'"},
         of->>'agreed_to_ads_on', '2026-04-03', of->>'ads_agreement', ${answer})
       from keys, sheet_rows where sheet_id = $2`,
      [agreed[name], lists.own],
    );
  }
  lists.found = await addFoundPeople(query, workspaceId);
  lists.saved = await addSavedSearch(query, { workspaceId, foundSheetId: lists.found });
}, 300_000);

beforeEach(async () => {
  workspace = await openWorkspace(clerkOrganizationId);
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

    expect(Math.min(...durations)).toBeLessThan(allowForSharedMachine(2000));
    expect(counted.leadCount).toBe(50_000);
    expect(counted.platforms.map(({ upTo }) => upTo)).toEqual([50_000, 50_000, 50_000]);
  },
);

async function measureAgreed(name: string, limit: number) {
  const measured = [await measure(agreed[name] ?? '')];
  for (let round = 1; round < 5; round += 1) {
    measured.push(await measure(agreed[name] ?? ''));
  }
  expect(Math.min(...measured.map(({ duration }) => duration))).toBeLessThan(
    allowForSharedMachine(limit),
  );
  return measured[0]?.counted;
}

test.each([
  ['English, different', plugin],
  ['Arabic, different', arabic],
])(
  'an extreme list, with 45,000 answers of 300 characters, is counted within four seconds (%s)',
  async (name, how) => {
    const counted = await measureAgreed(name, 4000);
    const needs = counted?.needs;
    expect(needs?.answers).toHaveLength(500);
    expect(needs?.answers[0]).toMatchObject({ how, count: 5000 });
    expect(needs?.otherAnswers).toBe(45_000 - 499);
    expect(counted?.platforms.map(({ upTo }) => upTo)).toEqual([5499, 5499, 5499]);
  },
);

test.each([['English, a few'], ['Arabic, a few']])(
  'counts 50,000 leads with a few answers within two seconds (%s)',
  async (name) => {
    const counted = await measureAgreed(name, 2000);
    expect(counted?.needs.answers.map(({ count }) => count)).toEqual(Array(5).fill(10_000));
    expect(counted?.platforms.map(({ upTo }) => upTo)).toEqual([50_000, 50_000, 50_000]);
  },
);

test('counts 50,000 leads that need every tick within two seconds', async () => {
  const counted = await measureAgreed('two countries', 2000);
  expect(
    counted?.platforms.map(({ upTo, withoutTicks }) => [upTo, ...withoutTicks.map((c) => c.upTo)]),
  ).toEqual([
    [50_000, 25_000, 25_000, 0],
    [50_000, 25_000, 25_000, 0],
    [50_000, 0, 25_000, 25_000, 0],
  ]);
});

test('leaves out everybody Swiftwing found the details of', async () => {
  const { counted } = await measure(lists.found);

  expect(counted.leadCount).toBe(100_000);
  expect(counted.platforms.map(({ upTo }) => upTo)).toEqual([100_000, 0, 0]);
});
