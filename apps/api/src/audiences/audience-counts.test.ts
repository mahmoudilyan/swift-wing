import { addToDoNotContact } from '@swift-wing/database';
import { findCount, leadKeys } from '@swift-wing/shared';
import type { AdPlatform, Estimate, TickKind, TickNeeds } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createAudiencePlans, tickEverything } from '../../tests/audience-plans.ts';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace, ApiLead } from '../../tests/open-ads-api.ts';

const api = await openAdsApi();
const { openWorkspace, query } = api;
const { openAudience, readEstimate } = createAudiencePlans(api);

const byEmail = { name: false, email: true, phone: false };
const everyWay = { name: true, email: true, phone: true };
const everywhere: AdPlatform[] = ['linkedin', 'meta', 'google_ads'];
const agreed = { agreed_to_ads_on: '2026-04-03', ads_agreement: 'Tick box in our plugin' };
const german = { country: 'Germany', ...agreed };
const at = (person: string) => `${person}@shop.example`;

const leads: ApiLead[] = [
  { work_email: at('ada'), name: 'Ada Lovelace', company: 'Acme', phone: '+12127365000' },
  { work_email: 'ada@home.example', phone: '(212) 736-5000' },
  { work_email: at('tom'), name: 'Tom', company: 'Tiles' },
  { name: 'Nora', company: 'Nails' },
  { ...german, work_email: at('bob'), phone: '+4930901830', name: 'Bob', company: 'Birch' },
  { ...german, work_email: 'bob@home.example', phone: '+4930901830', ads_agreement: 'On paper' },
  { country: 'Germany', work_email: 'bob@old.example', phone: '+4930901830' },
  { ...german, work_email: at('cleo'), ads_agreement: 'On paper' },
  { ...german, work_email: at('long'), ads_agreement: 'a'.repeat(301) },
  { ...german, phone: '+4930901820' },
  { country: 'Germany', work_email: at('dan') },
  { country: 'France', work_email: at('eve') },
  { country: 'call me', work_email: at('fay') },
  { country: 'Egypt', work_email: at('gus'), ...agreed },
  { country: 'Saudi Arabia', work_email: at('hana'), ...agreed },
  { country: 'Saudi Arabia', work_email: at('sami') },
  { work_email: at('out'), name: 'Out', company: 'Opted' },
  { work_email: at('found') },
];

async function openMixedList(companyCountries = ['US']) {
  const workspace = await openWorkspace(undefined, { companyCountries });
  const listId = await workspace.createList(leads);
  await addToDoNotContact(api.database, {
    workspaceId: workspace.workspaceId,
    leadKeys: leadKeys({ work_email: at('out') }),
  });
  await query(
    `update sheet_rows set origins = (select jsonb_build_object(key::text, 'finder')
       from sheet_columns where sheet_id = $1 and field = 'work_email')
     where sheet_id = $1 and values::text like '%found@%'`,
    [listId],
  );
  return { listId, workspace };
}

const subsets: TickKind[][] = [
  [],
  ['agreement'],
  ['us_notice'],
  ['agreement', 'us_notice'],
  ['agreement', 'google_first_party'],
  ['agreement', 'us_notice', 'google_first_party'],
];

function giveOnly(needs: TickNeeds, kinds: readonly TickKind[]) {
  const all = tickEverything(needs);
  return {
    answers: kinds.includes('agreement') ? all.answers : [],
    usNotice: kinds.includes('us_notice') && all.usNotice,
    google: kinds.includes('google_first_party') && all.google,
  };
}

function listCounts({ leadCount, platforms }: Estimate, open: readonly TickKind[]) {
  return platforms
    .map((count) => {
      const { leftOut, upTo } = findCount(count, open);
      const total = leftOut.reduce((sum, group) => sum + group.count, upTo);
      expect(total).toBe(leadCount);
      return { platform: count.platform, people: upTo, left_out: leftOut };
    })
    .toSorted(
      (left, right) => everywhere.indexOf(left.platform) - everywhere.indexOf(right.platform),
    );
}

type Audience = Awaited<ReturnType<typeof openAudience>>;

async function planAndRead(audience: Audience) {
  await audience.plan();
  return (await audience.readTargets()).map(({ left_out, people, platform }) => ({
    platform,
    people,
    left_out,
  }));
}

test.each([
  ['every way', everyWay],
  ['the email', byEmail],
])(
  'the form and the next sync count the same people and groups for every choice of ticks, by %s',
  async (_, match) => {
    const { listId, workspace } = await openMixedList();
    const shown = { listId, match, platforms: everywhere };
    const before = await readEstimate(workspace, shown);
    expect(before.needs).toMatchObject({ hasGooglePeople: true, hasUsPeople: true });

    for (const [index, given] of subsets.entries()) {
      const open = subsets[5]?.filter((kind) => !given.includes(kind)) ?? [];
      const audience = await openAudience(workspace, { ...shown, name: `Buyers ${index}` });
      await audience.save({ name: `Buyers ${index}`, ticks: giveOnly(before.needs, given) });

      const planned = await planAndRead(audience);
      expect(planned, given.join()).toEqual(listCounts(before, open));
      const settings = await readEstimate(workspace, shown, audience.id);
      expect(planned, given.join()).toEqual(listCounts(settings, open));
      expect((await audience.readPage()).leftOut.map(({ groups }) => groups)).toEqual(
        planned.map((target) => target.left_out),
      );
    }
  },
);

test('an older tick still counts where it covers, and only the new platform waits', async () => {
  const { listId, workspace } = await openMixedList();
  const shown = { listId, platforms: ['meta' as const] };
  const first = await readEstimate(workspace, shown);
  const audience = await openAudience(workspace, shown);
  await audience.save({ ticks: tickEverything(first.needs) });
  await workspace.connect('linkedin');
  const both = { ...shown, platforms: ['linkedin' as const, 'meta' as const] };
  await audience.save({ platforms: both.platforms });

  const settings = await readEstimate(workspace, both, audience.id);

  const counts = listCounts(settings, ['agreement', 'us_notice']);
  expect(await planAndRead(audience)).toEqual(counts);
  expect(counts.map(({ people }) => people > 0)).toEqual([false, true]);
  expect(settings.platforms[1]?.withoutTicks).toEqual([]);
});

async function countFor(workspace: AdsWorkspace, listId: string) {
  return readEstimate(workspace, { listId, platforms: everywhere });
}

test('a country of the company that closes everything leaves no tick to give', async () => {
  const { listId, workspace } = await openMixedList(['EG', 'US']);
  const { needs, platforms } = await countFor(workspace, listId);
  expect(platforms.map(({ upTo, withoutTicks }) => [upTo, withoutTicks])).toEqual([
    [0, []],
    [0, []],
    [0, []],
  ]);
  expect(needs).toMatchObject({ answers: [], hasUsPeople: false, hasGooglePeople: false });
});

test('before the company has answered nobody is counted for a platform', async () => {
  const { listId, workspace } = await openMixedList([]);
  expect(await countFor(workspace, listId)).toMatchObject({
    ...{ leadCount: leads.length, withPhone: 6, platforms: [] },
    needs: { answers: [], otherAnswers: 0, hasUsPeople: false, waitingFor: [] },
  });
  await workspace.saveCountries(['US']);
  expect((await countFor(workspace, listId)).platforms).toHaveLength(3);
});

test('the page shows the groups of the last sync while it is paused and after the list is gone', async () => {
  const { listId, workspace } = await openMixedList();
  const audience = await openAudience(workspace, { listId, platforms: ['meta'] });
  expect(await audience.readPage()).toMatchObject({ leftOut: [], closingCountries: [] });

  const before = Date.now();
  const [planned] = await planAndRead(audience);
  const { leftOut } = await audience.readPage();
  expect(leftOut).toMatchObject([{ platform: 'meta', groups: planned?.left_out }]);
  expect(Date.parse(leftOut[0]?.countedAt ?? '')).toBeGreaterThanOrEqual(before - 1000);

  await workspace.send('POST', `/audiences/${audience.id}/pause`);
  expect(await audience.readPage()).toMatchObject({ isPaused: true, leftOut });
  await query('update sheets set deleted_at = now() where id = $1', [listId]);
  expect(await audience.readPage()).toMatchObject({ list: { isDeleted: true }, leftOut });
  await workspace.saveCountries(['SA', 'US']);
  expect(await audience.readPage()).toMatchObject({ closingCountries: ['SA'] });
});
