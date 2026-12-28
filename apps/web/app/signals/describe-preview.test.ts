import type { SignalPreview } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createPreview, listId, shutOutPreview } from '../../tests/signal-example.ts';
import { describeAdvice, describeExample, describeOften, listCosts } from './describe-preview.ts';

test('the answer is a number of companies, with who was left out', () => {
  expect(describeOften(createPreview(), 'page_viewed')).toEqual({
    title: '8 companies in 30 days',
    text: 'That is how often it would have come in had it been on. 7 more were left out.',
  });
  expect(describeOften(createPreview({ companyCount: 1, leftOutCount: 1 }), 'form_sent')).toEqual({
    title: '1 company in 30 days',
    text: 'That is how often it would have come in had it been on. 1 more was left out.',
  });
});

test('nobody is explained by what was seen', () => {
  const seenNothing = { ...shutOutPreview, seen: { visits: 0, companies: 0, checked: 0 } };
  const checked = { ...shutOutPreview, seen: { visits: 0, companies: 0, checked: 84 } };
  expect(describeOften(shutOutPreview, 'page_viewed').text).toBe(
    '1,204 visits, 61 companies named, and none of them fits every rule.',
  );
  expect(describeOften(seenNothing, 'page_viewed').text).toBe(
    'No visit has come in yet. It counts from the first one.',
  );
  expect(describeOften(seenNothing, 'technology_changed').text).toContain('two checks');
  expect(describeOften(checked, 'technology_changed').text).toBe(
    '84 companies checked, and none of them fits every rule.',
  );
});

type ShutOut = NonNullable<SignalPreview['shutOut']>;

test('the rule that shuts everybody out is named, with a way to relax it', () => {
  const { shutOut } = shutOutPreview;
  if (shutOut === null) {
    throw new Error('The example shuts nobody out.');
  }
  expect(describeAdvice(shutOut, 20)).toEqual({
    title: '20 visits leave nobody',
    text: 'The most from one company was 5, by Pelican Freight. With 2 visits, 38 companies fit.',
    button: 'Use 2 visits',
  });
  const tools: ShutOut['relaxed'] = {
    leaveOutSheetIds: [],
    settings: {
      kind: 'technology_changed',
      sheetId: listId,
      technologies: ['zid', 'salla'],
      change: 'any',
    },
  };
  const buttonOf = (rule: ShutOut['rule'], relaxed = shutOut.relaxed) =>
    describeAdvice({ ...shutOut, rule, relaxed }, 1).button;
  expect(buttonOf('page')).toBe('Use any page');
  expect(buttonOf('technologies', tools)).toBe('Watch 2 tools');
  expect(buttonOf('change', tools)).toBe('Count starts and stops');
  expect(buttonOf('left_out')).toBe('Leave out no list');
});

test('an example shows what the company did', () => {
  expect(describeExample({ kind: 'form_sent', path: '/demo' })).toBe('/demo');
  expect(
    describeExample({ kind: 'technology_changed', technology: 'zid', change: 'stopped' }),
  ).toBe('Stopped using Zid');
});

test('a cost that may be lower is "up to", and nothing to pay is said as such', () => {
  expect(listCosts(createPreview())).toEqual({
    lines: [{ name: 'Finding up to 8 work emails', value: 'Up to 16 credits' }],
    total: 'Up to 16 credits',
  });
  expect(listCosts(shutOutPreview)).toEqual({ lines: [], total: 'No credits' });
});
