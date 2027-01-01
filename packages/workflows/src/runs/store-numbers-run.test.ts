import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import type { SiteAnswer } from '@swift-wing/shared';
import { expect, test, vi } from 'vitest';
import { openRunFixture } from '../../tests/run-fixture.ts';

const { createList, runToRest, withWorker } = await openRunFixture();
const companies = 'crawl4ai.companies.enrich';
const instagramProfile = 'crawl4ai.instagram.user.profile';

function openSource() {
  const fake = createFakeTreg();
  const treg = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    fetch: fake.handle,
    now: () => new Date(),
    log: () => undefined,
  });
  return {
    fake,
    source: { mode: 'sample', treg, tokenFingerprint: tokenFingerprint('sample') },
  } as const;
}

const site = {
  ...{ state: 'live', technologies: ['zid'], checkedAt: new Date(), countryHint: null },
  ...{ emails: [], phones: [], whatsapp: null, instagram: null, tiktok: null, snapchat: null },
  ...{ missingTechnologies: [], commercialRegistration: null, productCount: null },
} satisfies SiteAnswer;

function openSite(instagram: string | null) {
  return vi.fn((): Promise<SiteAnswer> => Promise.resolve({ ...site, instagram }));
}

const answer = (costMicros: number, body: unknown) =>
  ({ kind: 'provider', status: 200, costMicros, body }) as const;

test('reads the Instagram name from the website and then the followers', async () => {
  const { fake, source } = openSource();
  fake.script(instagramProfile, [
    answer(940, { rows: [{ username: 'noor.shop', followers: 24310 }] }),
  ]);
  const checkSite = openSite('https://instagram.com/noor.shop');
  const list = await createList({
    leads: [['Noor', 'noor.example']],
    output: 'instagram_followers',
  });

  const { run } = await withWorker({ checkSite, source }, async () =>
    runToRest(await list.startRun()),
  );

  expect(run).toMatchObject({ status: 'finished', spentMicros: 940 });
  expect(await list.readLeads()).toMatchObject([{ status: 'found', value: '24310' }]);
  expect(checkSite.mock.calls).toEqual([['noor.example']]);
});

test('pays nothing for a store without an Instagram link', async () => {
  const { fake, source } = openSource();
  const list = await createList({
    leads: [
      ['Noor', 'noor.example'],
      ['Lina', ''],
    ],
    output: 'instagram_followers',
  });

  const { run } = await withWorker({ checkSite: openSite(null), source }, async () =>
    runToRest(await list.startRun()),
  );

  expect(run).toMatchObject({ status: 'finished', spentMicros: 0 });
  expect(await list.readLeads()).toMatchObject([
    { status: 'missing_input', reason: 'instagram' },
    { status: 'missing_input', reason: 'domain' },
  ]);
  expect(fake.calls).toEqual([]);
});

test('pays once for industry and size, also when both run together', async () => {
  const { fake, source } = openSource();
  const company = { domain: 'noor.example', industry: 'retail', people_count: 12 };
  fake.script(companies, [answer(740, { data: company })]);
  const list = await createList({ leads: [['Noor', 'noor.example']], output: 'industry' });
  const size = await list.addColumn('company_size');
  const runs = [await list.startRun(), await size.startRun()];

  const [industryRun, sizeRun] = await withWorker({ source }, () =>
    Promise.all(runs.map((run) => runToRest(run))),
  );

  const spent = [industryRun, sizeRun].map((result) => result?.run.spentMicros ?? 0);
  expect(spent.toSorted((one, other) => one - other)).toEqual([0, 740]);
  expect(fake.calls).toHaveLength(1);
  expect(await list.readLeads()).toMatchObject([{ status: 'found', value: 'retail' }]);
  expect(await size.readLeads()).toMatchObject([{ status: 'found', value: '12' }]);
});

test('says a store runs no ads that we can find, and names what that cost', async () => {
  const { fake, source } = openSource();
  fake.script('crawl4ai.meta-ads.library.search', [
    answer(1450, { rows: [{ is_active: true, link_url: 'https://other.example/', cards: [] }] }),
  ]);
  const list = await createList({ leads: [['Noor', 'noor.example']], output: 'meta_ads' });

  const { run } = await withWorker({ source }, async () => runToRest(await list.startRun()));

  expect(run).toMatchObject({ status: 'finished', spentMicros: 1450 });
  expect(await list.readLeads()).toMatchObject([{ status: 'no_match', costMicros: 1450 }]);
});

test('never says a store has no Instagram when its website could not be read', async () => {
  const { fake, source } = openSource();
  const list = await createList({
    leads: [
      ['Noor', 'blocked.example'],
      ['Lina', 'broken.example'],
    ],
    output: 'instagram_followers',
  });
  const checkSite = (domain: string): Promise<SiteAnswer> =>
    domain === 'broken.example'
      ? Promise.reject(new Error('The page broke'))
      : Promise.resolve({ ...site, state: 'blocked' });

  const { run } = await withWorker({ checkSite, source }, async () =>
    runToRest(await list.startRun()),
  );

  expect(run).toMatchObject({ status: 'finished', spentMicros: 0 });
  expect(await list.readLeads()).toMatchObject([{ status: 'failed' }, { status: 'failed' }]);
  expect(fake.calls).toEqual([]);
});

test('one website that keeps asking to slow down does not hold the run open', async () => {
  const { fake, source } = openSource();
  fake.script(instagramProfile, [
    answer(940, { rows: [{ username: 'noor.shop', followers: 24310 }] }),
  ]);
  const list = await createList({
    leads: [
      ['Lina', 'busy.example'],
      ['Noor', 'noor.example'],
    ],
    output: 'instagram_followers',
  });
  const askBusySite = vi.fn((): Promise<SiteAnswer> =>
    Promise.resolve({
      ...{ state: 'waiting', network: 'busy', waitMs: 180_000 },
      ...{ isPaused: true, wasRefused: true, hasAnsweredOthers: false },
    }),
  );
  const readSite = openSite('https://instagram.com/noor.shop');
  const checkSite = (domain: string) => (domain === 'busy.example' ? askBusySite() : readSite());

  const { run } = await withWorker({ checkSite, source }, async () =>
    runToRest(await list.startRun()),
  );

  expect(run).toMatchObject({ status: 'finished', spentMicros: 940 });
  expect(askBusySite).toHaveBeenCalledTimes(3);
  expect(await list.readLeads()).toMatchObject([
    { status: 'failed' },
    { status: 'found', value: '24310' },
  ]);
});
