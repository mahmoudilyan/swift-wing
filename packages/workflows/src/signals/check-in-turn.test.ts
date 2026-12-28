import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test } from 'vitest';
import { checkInTurn } from './check-in-turn.ts';

const domains = Array.from({ length: 12 }, (_, index) => `store${String(index)}.example`);

async function watch(hostOf: (index: number) => string, isOver = () => false) {
  const open: string[] = [];
  let most = 0;
  let mostAtHost = 0;
  const hostOfDomain = (domain: string) => hostOf(domains.indexOf(domain));
  const done = await checkInTurn(domains, {
    ...{ atOnce: 5, isOver },
    findHost: (domain) => Promise.resolve(hostOfDomain(domain)),
    check: async (domain) => {
      const host = hostOfDomain(domain);
      open.push(host);
      most = Math.max(most, open.length);
      mostAtHost = Math.max(mostAtHost, open.filter((name) => name === host).length);
      await sleep(2);
      open.splice(open.indexOf(host), 1);
      return domain;
    },
  });
  return { done: done.map(({ result }) => result).toSorted(), most, mostAtHost };
}

test('checks five websites at a time', async () => {
  expect(await watch(String)).toEqual({ done: domains.toSorted(), most: 5, mostAtHost: 1 });
});

test('asks one server one question at a time', async () => {
  expect(await watch((index) => (index % 3 === 0 ? 'own' : 'shared'))).toMatchObject({
    done: domains.toSorted(),
    mostAtHost: 1,
  });
});

test('starts nothing once the time is over', async () => {
  let asked = 0;
  const { done } = await watch(
    () => 'shared',
    () => (asked += 1) > 9,
  );
  expect(done.length).toBeLessThan(domains.length);
});
