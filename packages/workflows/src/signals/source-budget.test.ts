import { sumSourceCosts } from '@swift-wing/database';
import { expect, test, vi } from 'vitest';
import { createAreaContext } from '../../tests/area-context.ts';
import { openTestDatabase } from '../../tests/run-fixture.ts';
import type { AreaContext } from '../areas/area-activities.ts';
import { createSourceBudget } from './source-budget.ts';

const database = await openTestDatabase();

function openBudget(day: string, signalDailyLimitMicros: number) {
  const at = new Date(`${day}T10:00:00Z`);
  const log = vi.fn<AreaContext['log']>();
  const context = createAreaContext({ database, log, signalDailyLimitMicros, now: () => at });
  const { askSource } = createSourceBudget(context);
  const readCosts = () =>
    sumSourceCosts(database, { from: at, to: new Date(at.getTime() + 60_000) });
  return { askSource, log, readCosts };
}

const jobs = { source: 'job_posts', micros: 1000 };

test('asks a source, answers what it said and keeps what it cost', async () => {
  const { askSource, log, readCosts } = openBudget('2026-01-01', 1000);
  const ask = vi.fn(() => Promise.resolve({ answer: ['Buyer'], costMicros: 250 }));

  expect(await askSource(jobs, ask)).toEqual({ status: 'answered', answer: ['Buyer'] });
  expect(await readCosts()).toBe(250);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(log).not.toHaveBeenCalled();
});

test('asks nothing over the limit of the day, and writes that to the log once', async () => {
  const { askSource, log } = openBudget('2026-01-02', 1500);
  const ask = vi.fn(() => Promise.resolve({ answer: null, costMicros: 1000 }));

  await askSource(jobs, ask);
  const stopped = await Promise.all([1, 2, 3].map(() => askSource(jobs, ask)));

  expect(stopped).toEqual([1, 2, 3].map(() => ({ status: 'limit_reached' })));
  expect(ask).toHaveBeenCalledTimes(1);
  expect(log.mock.calls).toEqual([
    [
      'warn',
      'Checks of signals stopped until tomorrow, because the limit of the day is reached',
      { source: 'job_posts', spentMicros: 1000, limitMicros: 1500 },
    ],
  ]);
});

test('a source that broke off counts with its whole price', async () => {
  const { askSource, readCosts } = openBudget('2026-01-03', 1000);
  await expect(askSource(jobs, () => Promise.reject(new Error('Gone')))).rejects.toThrow('Gone');

  expect(await readCosts()).toBe(0);
  const ask = vi.fn(() => Promise.resolve({ answer: null, costMicros: 0 }));
  expect(await askSource(jobs, ask)).toEqual({ status: 'limit_reached' });
  expect(ask).not.toHaveBeenCalled();
});
