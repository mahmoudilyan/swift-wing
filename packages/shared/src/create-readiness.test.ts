import { expect, test, vi } from 'vitest';
import { createReadiness } from './create-readiness.ts';

const passes = () => Promise.resolve();
const fails = (reason: string) => () => Promise.reject(new Error(reason));

test('is ready when every check passes', async () => {
  const report = vi.fn();
  const isReady = createReadiness({ checks: { postgres: passes, temporal: passes }, report });

  expect(await isReady()).toBe(true);
  expect(report).not.toHaveBeenCalled();
});

test('is not ready when one check fails, and reports which one', async () => {
  const report = vi.fn();
  const checks = { postgres: passes, temporal: fails('refused') };

  expect(await createReadiness({ checks, report })()).toBe(false);
  expect(report.mock.calls).toEqual([['temporal', new Error('refused')]]);
});

test('counts a check that never answers as failed', async () => {
  const report = vi.fn();
  const checks = { postgres: () => new Promise<void>(() => undefined) };

  expect(await createReadiness({ checks, limitMs: 20, report })()).toBe(false);
  expect(report).toHaveBeenCalledWith('postgres', new Error('No answer within 20 ms'));
});

test('shares an answer for a while, so that nobody can wear out Postgres with it', async () => {
  let time = 0;
  const postgres = vi.fn(passes);
  const isReady = createReadiness({
    checks: { postgres },
    now: () => time,
    report: vi.fn(),
    restMs: 1000,
  });

  await Promise.all([isReady(), isReady()]);
  time = 999;
  await isReady();
  expect(postgres).toHaveBeenCalledTimes(1);

  time = 1000;
  await isReady();
  expect(postgres).toHaveBeenCalledTimes(2);
});
