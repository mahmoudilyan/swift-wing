import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import type { SiteAnswer, SiteCheck, SiteWait } from '@swift-wing/shared';
import { expect, test, vi } from 'vitest';
import { openRunFixture } from '../../tests/run-fixture.ts';
import { shareSiteChecks } from '../websites/share-site-checks.ts';

const { createList, database, runToRest, withWorker } = await openRunFixture();

const fake = createFakeTreg();
const source = {
  mode: 'sample',
  tokenFingerprint: tokenFingerprint('sample'),
  treg: createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    fetch: fake.handle,
    now: () => new Date(),
    log: () => undefined,
  }),
} as const;

function describeStore(values: Partial<SiteCheck> = {}): SiteCheck {
  return {
    ...{ state: 'live', technologies: ['zid', 'tabby'], checkedAt: new Date() },
    ...{ countryHint: null, emails: [], phones: [], whatsapp: '+966500000001' },
    ...{ instagram: 'https://instagram.com/noor', tiktok: null, snapchat: null },
    ...{ commercialRegistration: '1010123456', productCount: 0 },
    ...{ tools: ['meta_pixel', 'hubspot'], ...values },
  };
}

const waiting: SiteWait = {
  ...{ state: 'waiting', network: 'zid', waitMs: 5, isPaused: false },
  ...{ wasRefused: false, hasAnsweredOthers: true },
};

test.each([
  { output: 'whatsapp', value: '+966500000001' },
  { output: 'instagram', value: 'https://instagram.com/noor' },
  { output: 'commercial_registration', value: '1010123456' },
  { output: 'tools', value: 'Zid, Tabby, Meta Pixel, HubSpot' },
  { output: 'product_count', value: '0' },
] as const)('fills $output from the website without credits', async ({ output, value }) => {
  const list = await createList({
    leads: [['Noor', 'https://www.noor.example/ar']],
    monthlyAllowanceMicros: 0,
    output,
  });
  const checkSite = vi.fn((): Promise<SiteAnswer> => Promise.resolve(describeStore()));

  const { run } = await withWorker({ checkSite, source }, async () =>
    runToRest(await list.startRun(null)),
  );

  expect(run).toMatchObject({ status: 'finished', spentMicros: 0, reservedMicros: 0 });
  expect(await list.readLeads()).toMatchObject([{ status: 'found', value }]);
  expect(checkSite.mock.calls).toEqual([['noor.example']]);
  expect(fake.calls).toEqual([]);
});

test('reads a website once for all its leads and all its columns', async () => {
  const leads = [
    ['Noor', 'noor-shared.example'],
    ['Lina', 'www.noor-shared.example'],
  ] as const;
  const [first, second] = await Promise.all([
    createList({ leads, output: 'whatsapp' }),
    createList({ leads, output: 'tiktok' }),
  ]);
  const readSite = vi.fn((): Promise<SiteAnswer> => Promise.resolve(describeStore()));
  const checkSite = shareSiteChecks({
    checkSite: readSite,
    database,
    now: () => new Date(),
  });

  await withWorker({ checkSite, source }, async () => {
    await runToRest(await first.startRun());
    await runToRest(await second.startRun());
  });

  expect(readSite).toHaveBeenCalledTimes(1);
  expect(await first.readLeads()).toMatchObject([{ status: 'found' }, { status: 'found' }]);
  expect(await second.readLeads()).toMatchObject([{ status: 'no_match' }, { status: 'no_match' }]);
});

test('waits for its turn on a platform instead of giving up', async () => {
  const list = await createList({ leads: [['Noor', 'noor.example']], output: 'whatsapp' });
  const checkSite = vi
    .fn<() => Promise<SiteAnswer>>()
    .mockResolvedValue(describeStore())
    .mockResolvedValueOnce(waiting)
    .mockResolvedValueOnce({ ...waiting, waitMs: 60_000 });

  await withWorker({ checkSite, source }, async () => runToRest(await list.startRun()));

  expect(checkSite).toHaveBeenCalledTimes(3);
  expect(await list.readLeads()).toMatchObject([{ status: 'found' }]);
});

test('tells leads without a website from websites that do not answer', async () => {
  const list = await createList({
    leads: [
      ['Noor', ''],
      ['Lina', 'salla.sa'],
      ['Sara', 'blocked.example'],
      ['Huda', 'gone.example'],
      ['Mona', 'cut.example'],
    ],
    output: 'whatsapp',
  });
  const answers: Record<string, Partial<SiteCheck>> = {
    'blocked.example': { state: 'blocked' },
    'gone.example': { state: 'gone' },
    'cut.example': { isCut: true },
  };
  const checkSite = (domain: string) =>
    Promise.resolve(describeStore({ whatsapp: null, ...answers[domain] }));

  await withWorker({ checkSite, source }, async () => runToRest(await list.startRun()));

  expect((await list.readLeads()).map(({ status }) => status)).toEqual([
    'missing_input',
    'missing_input',
    'failed',
    'no_match',
    'failed',
  ]);
});
