import { expect, test } from 'vitest';
import { describeBuildResult } from './describe-build-result.ts';

const finishedAt = '2026-12-15T12:00:00.000Z';
const now = Date.parse(finishedAt) + 60_000;
const nothing = {
  checkedCount: 0,
  goneCount: 0,
  outsideCount: 0,
  knownCount: 0,
  unfitCount: 0,
  unconfirmedCount: 0,
  changedCount: 0,
  uncheckedCount: 0,
  endedEarly: false,
  waiting: null,
};
const build = {
  status: 'finished',
  addedCount: 60,
  requestedCount: 60,
  finishedAt,
  companies: nothing,
} as const;

test('says what was added and what was left out', () => {
  expect(describeBuildResult(build, now)).toEqual({
    title: '60 companies were added',
    text: '',
    tone: 'plain',
  });
  const companies = { ...nothing, goneCount: 1, knownCount: 4, unfitCount: 1200 };
  expect(describeBuildResult({ ...build, addedCount: 41, companies }, now)).toEqual({
    title: '41 of 60 companies were added',
    text: 'Left out at no cost: 1 that is gone, 4 you already have or asked to leave out and 1,200 without what you asked for.',
    tone: 'plain',
  });
});

test('says how to go on when a search gave up before the end', () => {
  const companies = { ...nothing, endedEarly: true, knownCount: 1500 };
  expect(describeBuildResult({ ...build, addedCount: 0, companies }, now)?.text).toBe(
    'Left out at no cost: 1,500 you already have or asked to leave out. The search ended early, because too little of what it read could be added. Ask for more companies to search further.',
  );
});

test('says that a search which stopped is paid only for what it added', () => {
  expect(describeBuildResult({ ...build, status: 'failed', addedCount: 20 }, now)).toEqual({
    title: 'The search stopped after 20 of 60 companies',
    text: 'You paid only for the companies that were added.',
    tone: 'failed',
  });
});

test('says who stopped a search and what could not be checked', () => {
  const companies = { ...nothing, changedCount: 2, uncheckedCount: 7 };
  expect(
    describeBuildResult({ ...build, status: 'cancelled', addedCount: 20, companies }, now),
  ).toEqual({
    title: 'The search was stopped after 20 of 60 companies',
    text: 'You paid only for the companies that were added. Left out at no cost: 2 now on another platform. 7 could not be checked, at no cost.',
    tone: 'plain',
  });
});

test('says nothing about people, a running search or one from last week', () => {
  expect(describeBuildResult(null, now)).toBeNull();
  expect(describeBuildResult({ ...build, companies: null }, now)).toBeNull();
  expect(describeBuildResult({ ...build, status: 'running', finishedAt: null }, now)).toBeNull();
  expect(describeBuildResult(build, now + 7 * 24 * 60 * 60 * 1000)).toBeNull();
});
