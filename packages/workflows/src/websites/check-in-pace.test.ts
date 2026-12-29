import { setTimeout as sleep } from 'node:timers/promises';
import type { CheckSite, SiteAnswer, SiteWait } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createUnread } from '../companies/check-companies.ts';
import { checkInPace } from './check-in-pace.ts';

const websites = (count: number, name: string) =>
  Array.from({ length: count }, (_, index) => ({
    ...{ domain: `${name}${String(index)}.example`, network: null },
  }));
const answer = () => createUnread(new Date());
const waitFor = (network: string, change: Partial<SiteWait>): SiteWait => ({
  ...{ state: 'waiting', network, waitMs: 0, isPaused: false },
  ...{ wasRefused: false, hasAnsweredOthers: false },
  ...change,
});

function openHost(paceMs: number) {
  let nextAt = 0;
  let open = 0;
  const seen = { most: 0, attempts: 0 };
  const visit = async (): Promise<SiteAnswer> => {
    seen.attempts += 1;
    const now = Date.now();
    if (now < nextAt) {
      return waitFor('shared', { waitMs: nextAt - now });
    }
    nextAt = now + paceMs;
    open += 1;
    seen.most = Math.max(seen.most, open);
    await sleep(2);
    open -= 1;
    return answer();
  };
  return { seen, visit };
}

async function run(domains: ReturnType<typeof websites>, checkSite: CheckSite, lastsMs = 10_000) {
  const done: string[] = [];
  const left = await checkInPace(domains, {
    ...{ atOnce: 20, checkSite, endsAt: Date.now() + lastsMs },
    onAnswer: ({ domain }) => {
      done.push(domain);
    },
  });
  return { done, left };
}

test('visits one platform in turn, and all others at full speed meanwhile', async () => {
  const { seen, visit } = openHost(20);
  const doneAt = new Map<string, number>();
  const startedAt = Date.now();
  const { done, left } = await run(
    [...websites(30, 'shared'), ...websites(60, 'own')],
    async (domain) => {
      const found = domain.startsWith('own') ? answer() : await visit();
      doneAt.set(domain, Date.now() - startedAt);
      return found;
    },
  );

  expect(done).toHaveLength(90);
  expect(left).toEqual([]);
  expect(seen.most).toBe(1);
  expect(seen.attempts).toBeLessThan(200);
  expect(doneAt.get('own59.example')).toBeLessThan(doneAt.get('shared29.example') ?? 0);
});

test('does not sit out a pause, and puts the refused website last', async () => {
  const refused = waitFor('shared', { waitMs: 60_000, isPaused: true, wasRefused: true });
  const startedAt = Date.now();
  let asked = 0;
  const { done, left } = await run([...websites(3, 'shared'), ...websites(2, 'own')], (domain) => {
    if (domain.startsWith('own')) {
      return Promise.resolve(answer());
    }
    asked += 1;
    return Promise.resolve(asked === 1 ? refused : { ...refused, wasRefused: false });
  });

  expect(Date.now() - startedAt).toBeLessThan(2000);
  expect(done).toHaveLength(2);
  expect(left.map(({ refusals, website }) => [website.domain, refusals.length])).toEqual([
    ['shared1.example', 0],
    ['shared2.example', 0],
    ['shared0.example', 1],
  ]);
});

test('starts nothing once the time is over, and hands back what is left', async () => {
  const { visit } = openHost(50);
  const { done, left } = await run(websites(30, 'shared'), visit, 200);

  expect(done.length).toBeGreaterThan(1);
  expect(done.length).toBeLessThan(10);
  expect(done.length + left.length).toBe(30);
});

test('knows that a platform paused, also for a website that missed its turn before', async () => {
  const before = waitFor('shared', { waitMs: 5000 });
  const paused = waitFor('shared', { waitMs: 60_000, isPaused: true, wasRefused: true });
  const { left } = await run(websites(3, 'shared'), async (domain) => {
    await sleep(domain === 'shared0.example' ? 5 : 1);
    return domain === 'shared2.example' ? before : paused;
  });

  expect(left.map(({ wait }) => wait?.isPaused)).toEqual([true, true, true]);
});
