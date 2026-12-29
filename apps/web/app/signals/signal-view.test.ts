import { offeredSignalKinds } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  createTracked,
  exampleTracked,
  noCounts,
  stoppedTracked,
} from '../../tests/signal-example.ts';
import {
  describeNothing,
  firstView,
  readSignalView,
  toggleSignalFilter,
  writeSignalView,
} from './signal-view.ts';
import { listKindChoices, pickTracked, readTrackedView, writeTrackedView } from './tracked-view.ts';

test('a view survives the address, and nonsense falls away', () => {
  const view = { search: 'قهوة', filters: ['script', 'failed'], page: 3 } as const;
  expect(readSignalView(writeSignalView(view))).toEqual(view);
  expect(writeSignalView(firstView).toString()).toBe('');
  expect(readSignalView(new URLSearchParams('view=hiring,done&page=-4'))).toEqual({
    search: '',
    filters: ['done'],
    page: 1,
  });
});

test('ticking keeps the order of the menu', () => {
  expect(toggleSignalFilter(['failed'], 'form', true)).toEqual(['form', 'failed']);
  expect(toggleSignalFilter(['form', 'failed'], 'form', false)).toEqual(['failed']);
});

test('finding nothing says which choice leaves nothing', () => {
  const counts = { ...noCounts, form: 4, failed: 1 };
  const describe = (search: string, filters: readonly ('failed' | 'form' | 'script')[]) =>
    describeNothing({ search, filters, page: 1 }, counts);
  expect(describe('', ['form', 'failed'])).toEqual({
    title: 'No signal from a form failed',
    text: '4 came from a form and 1 failed, but none did both.',
  });
  expect(describe('', ['script']).title).toBe('No signal came from a visit');
  expect(describe('', ['failed']).title).toBe('No signal failed');
  expect(describe('', ['form', 'script']).title).toBe('No signal matches');
  expect(describe('osprey', []).title).toBe('No signal matches "osprey"');
});

test('a kind that is not offered is in the menu only once somebody tracks it', () => {
  expect(listKindChoices(exampleTracked, [])).toEqual(offeredSignalKinds);
  expect(listKindChoices(stoppedTracked, [])).toEqual(offeredSignalKinds);
  const meeting = createTracked({ kind: 'meeting', settings: { kind: 'meeting', change: 'any' } });
  expect(listKindChoices([meeting], [])).toEqual([...offeredSignalKinds, 'meeting']);
  expect(listKindChoices([], ['meeting'])).toContain('meeting');
});

test('tracked signals are found by name, by what they watch and by state', () => {
  const find = (address: string) =>
    pickTracked(exampleTracked, readTrackedView(new URLSearchParams(address))).map(
      ({ name }) => name,
    );
  expect(find('q=باستخدام')).toEqual(['يبدأ باستخدام زد']);
  expect(find('q=ZID')).toHaveLength(1);
  expect(find('view=failing')).toEqual(['Asks for a demo']);
  expect(find('view=page_viewed,off')).toEqual(['Reads the docs']);
  expect(find('view=on,off')).toHaveLength(4);
  expect(pickTracked(stoppedTracked, readTrackedView(new URLSearchParams('view=failing')))).toEqual(
    stoppedTracked,
  );
  expect(writeTrackedView({ search: 'a', filters: ['on'] }).toString()).toBe('q=a&view=on');
});
