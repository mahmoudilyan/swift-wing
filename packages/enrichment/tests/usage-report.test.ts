import { expect, test } from 'vitest';
import { findPriceProblems, findSpendDifferences } from '../src/treg/index.ts';
import { readCatalogPrice, readSpendReport } from '../src/treg/usage-report.ts';

test('reads one day of spending and keeps the untagged part apart', () => {
  const rows = [
    { day: '2026-12-25', tag: 'workspace=a', cost_micro: 1 },
    { day: '2026-12-26', tag: 'workspace=a', cost_micro: 20 },
    { day: '2026-12-26T00:00:00Z', tag: 'a', cost_micro: 30 },
    { day: '2026-12-26', tag: null, cost_micro: 400 },
  ];

  expect(readSpendReport({ rows }, '2026-12-26')).toEqual({
    microsByWorkspace: new Map([['a', 50]]),
    untaggedMicros: 400,
  });
  expect(readSpendReport({ usage: [] }, '2026-12-26')).toBeNull();
});

test('finds differences above 1,000 micros in both directions', () => {
  const report = {
    microsByWorkspace: new Map([
      ['same', 5000],
      ['close', 6000],
      ['more', 6001],
    ]),
    untaggedMicros: 0,
  };
  const recorded = new Map([
    ['same', 5000],
    ['close', 5000],
    ['more', 5000],
    ['missing', 1001],
  ]);

  expect(findSpendDifferences(report, recorded)).toEqual([
    { workspaceId: 'more', reportedMicros: 6001, recordedMicros: 5000 },
    { workspaceId: 'missing', reportedMicros: 0, recordedMicros: 1001 },
  ]);
});

test('finds what changed about an endpoint', () => {
  const endpoint = { cost: { usd: 0.001 }, blocked: true, superseded_by: 'new', async: true };
  const reading = readCatalogPrice({ endpoint });
  if (reading.kind !== 'price') {
    throw new Error('Expected a price.');
  }

  expect(findPriceProblems('crawl4ai.people.email.find', reading)).toEqual([
    'price_changed',
    'blocked',
    'superseded',
    'not_synchronous',
  ]);
  expect(readCatalogPrice({ cost: { usd: 0 } })).toMatchObject({ kind: 'price', priceMicros: 0 });
  expect(readCatalogPrice({ endpoint: { cost: {} } })).toEqual({ kind: 'unreadable' });
});
