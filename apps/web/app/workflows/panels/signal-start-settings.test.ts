import { expect, test } from 'vitest';
import { describeRest, describeSignalChoice, sumMonth } from './signal-start-settings.tsx';

const pricing = {
  id: 'pricing',
  name: 'Pricing visits',
  kind: 'page_viewed' as const,
  watches: 'Pages with /pricing in the address on acme.example, twice in 7 days',
  restDays: 30,
  enabled: true,
  month: { wentIn: 38, leftOut: 7 },
};
const demo = { ...pricing, id: 'demo', restDays: 0, month: { wentIn: 2, leftOut: 1 } };

test('says what a signal watches, and that a signal is off', () => {
  expect(describeSignalChoice(pricing)).toBe(pricing.watches);
  expect(describeSignalChoice({ ...pricing, enabled: false })).toBe(
    `${pricing.watches}. This signal is off, so nothing starts.`,
  );
  expect(describeSignalChoice(undefined)).toBe('Starts with every signal you track.');
});

test('says when the same company starts again', () => {
  expect(describeRest(pricing)).toMatch(/^After 30 days\./u);
  expect(describeRest({ ...pricing, restDays: 1 })).toMatch(/^After 1 day\./u);
  expect(describeRest(demo)).toBe('Every time the signal comes in.');
  expect(describeRest(undefined)).toMatch(/each signal/u);
});

test('counts the month of one signal, or of all of them', () => {
  expect(sumMonth([pricing, demo], 'demo')).toEqual({ wentIn: 2, leftOut: 1 });
  expect(sumMonth([pricing, demo], null)).toEqual({ wentIn: 40, leftOut: 8 });
  expect(sumMonth([pricing, demo], 'gone')).toEqual({ wentIn: 0, leftOut: 0 });
});
