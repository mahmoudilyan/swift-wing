import { expect, test } from 'vitest';
import { describeProgress } from './describe-build-progress.ts';
import { describeBuild } from './describe-count.ts';

const moments = { now: new Date('2026-12-15T12:00:00.000Z'), timeZone: 'Asia/Riyadh' };
const counts = {
  checkedCount: 25,
  goneCount: 5,
  outsideCount: 0,
  knownCount: 0,
  unfitCount: 0,
  unconfirmedCount: 0,
  changedCount: 0,
  uncheckedCount: 0,
  endedEarly: false,
};
const waiting = { platform: 'Salla', until: '2026-12-15T12:32:00.000Z' };
const build = {
  status: 'running',
  addedCount: 20,
  requestedCount: 1200,
  finishedAt: null,
  companies: { ...counts, waiting },
} as const;

test('says what a search waits for, how far it is and when it goes on', () => {
  expect(describeBuild({ build })).toBe('Waiting for Salla, 20 of 1,200');
  expect(describeProgress(build, moments)).toEqual({
    title: 'Waiting for Salla',
    text: 'Salla asked us to slow down. 20 of 1,200 companies were added. The search goes on by itself. Next try: Today, 15:32. Waiting costs nothing.',
    tone: 'capped',
  });
});

test('names no platform it does not know, and no time that has passed', () => {
  const companies = { ...counts, waiting: { platform: null, until: moments.now.toISOString() } };
  expect(describeBuild({ build: { ...build, companies } })).toBe(
    'Waiting for a website host, 20 of 1,200',
  );
  expect(describeProgress({ ...build, companies }, moments)?.text).toBe(
    'It asked us to slow down. 20 of 1,200 companies were added. The search goes on in a moment. Waiting costs nothing.',
  );
});

test('says that checked websites are being added, and nothing about people', () => {
  const companies = { ...counts, waiting: null };
  expect(describeBuild({ build: { ...build, companies } })).toBe('Adding companies, 20 of 1,200');
  expect(describeProgress({ ...build, companies }, moments)?.tone).toBe('running');
  expect(describeProgress({ ...build, companies: null }, moments)).toBeNull();
});
