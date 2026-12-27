import { expect, test } from 'vitest';
import { createAreaContext } from '../../tests/area-context.ts';
import { areas } from './areas.ts';
import { collectActivities } from './collect-activities.ts';

const work = () => Promise.resolve();

test('gives each queue the activities of all areas', () => {
  const collected = collectActivities(
    [
      () => ({ activities: { lists: { indexLeads: work } } }),
      () => ({ activities: { lists: { countPeople: work }, audiences: { sendBatch: work } } }),
    ],
    createAreaContext(),
  );

  expect(Object.keys(collected.lists)).toEqual(['indexLeads', 'countPeople']);
  expect(Object.keys(collected.audiences)).toEqual(['sendBatch']);
  expect(Object.keys(collected.automations)).toEqual([]);
});

test('refuses two activities or jobs with one name on a queue', () => {
  const collect = (...parts: Parameters<typeof collectActivities>[0]) =>
    collectActivities(parts, createAreaContext());

  expect(() =>
    collect(
      () => ({ activities: { lists: { read: work } } }),
      () => ({ activities: { lists: { read: work } } }),
    ),
  ).toThrow('Two areas have an activity read on the queue lists');
  expect(() =>
    collect(
      () => ({ maintenance: { purgeOld: work } }),
      () => ({ purge: { purgeOld: work } }),
    ),
  ).toThrow('Two areas have an activity purgeOld on the queue maintenance');
});

test('the areas of the app fit together', () => {
  expect(() => collectActivities(areas, createAreaContext())).not.toThrow();
});
