import { expect, test } from 'vitest';
import { createRateGate } from '../src/treg/rate-gate.ts';

const search = 'dropleads.people.search';

function openGate() {
  let time = Date.parse('2026-12-26T22:00:00.000Z');
  const waits: number[] = [];
  const gate = createRateGate(
    () => new Date(time),
    (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  );
  return {
    waits,
    pass: (ms: number) => {
      time += ms;
    },
    take: async (count: number, endpointId: string, isBackground: boolean) => {
      const turns: number[] = [];
      for (let index = 0; index < count; index += 1) {
        turns.push(await gate.takeTurn(endpointId, isBackground));
      }
      return turns.filter((ms) => ms > 0);
    },
  };
}

test('keeps a third of the searches for previews', async () => {
  const { pass, take, waits } = openGate();

  await expect(take(41, search, true)).resolves.toEqual([60_000]);
  await expect(take(21, search, false)).resolves.toEqual([60_000]);
  expect(waits).toEqual([]);
  pass(60_000);
  await expect(take(40, search, true)).resolves.toEqual([]);
});

test('waits up to 5 seconds for a turn', async () => {
  const { pass, take, waits } = openGate();
  await take(60, search, false);
  pass(56_000);

  await expect(take(1, search, false)).resolves.toEqual([]);
  expect(waits).toEqual([4000]);
});

test('spreads a burst over the next seconds', async () => {
  const { take, waits } = openGate();

  await expect(take(24, 'aiark.people.phone.find', true)).resolves.toEqual([]);
  await expect(take(1, 'aiark.people.phone.find', true)).resolves.toEqual([6000]);
  expect(waits.slice(0, 5)).toEqual([1000, 1000, 1000, 1000, 2000]);
});

test('does not hold back providers without a known limit', async () => {
  const { take } = openGate();

  await expect(take(500, 'crawl4ai.people.email.find', true)).resolves.toEqual([]);
});
