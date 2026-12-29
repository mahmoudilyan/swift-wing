import { expect, test } from 'vitest';
import {
  createTrackedSignalSchema,
  signalActionTypes,
  trackedSignalInputSchema,
} from './tracked-signal.ts';

const sheetId = '0199c3b0-0000-7000-8000-000000000001';
const siteId = '0199c3b0-0000-7000-8000-000000000002';
const input = {
  name: 'Pricing visits',
  sheetId,
  settings: { kind: 'page_viewed', siteId, pathContains: ' /pricing ', times: 2, withinDays: 7 },
  actions: [
    { type: 'find_email' },
    { type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } },
  ],
};
const watch = {
  kind: 'technology_changed',
  sheetId,
  technologies: ['zid', 'zid'],
  change: 'any',
};
const accepts = (change: object) =>
  trackedSignalInputSchema.safeParse({ ...input, ...change }).success;

test('reads a signal and fills in the usual limits', () => {
  const signal = trackedSignalInputSchema.parse(input);
  expect(signal).toMatchObject({ restDays: 7, mostPerDay: 50, leaveOutSheetIds: [] });
  expect(signal.settings).toMatchObject({ pathContains: '/pricing' });
  expect(signal.actions.map(({ type }) => type)).toEqual(['find_email', 'post_to_slack']);
});

test('knows every action', () => {
  const actions = [
    { type: 'find_email' },
    { type: 'find_phone' },
    { type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } },
    { type: 'send_to_hubspot' },
    { type: 'call_webhook', url: 'https://hooks.example/a' },
    { type: 'add_to_audience', audienceId: siteId },
    { type: 'start_workflow', workflowId: siteId },
  ];
  expect(actions.map(({ type }) => type)).toEqual(signalActionTypes);
  expect(accepts({ actions })).toBe(true);
  expect(accepts({ actions: [] })).toBe(true);
});

test.each([
  { actions: [{ type: 'find_email' }, { type: 'find_email' }] },
  { actions: [{ type: 'post_to_slack' }] },
  { actions: [{ type: 'call_webhook', url: 'ftp://hooks.example' }] },
  { restDays: 91 },
  { mostPerDay: 0 },
  { mostPerDay: 1001 },
  { settings: { ...input.settings, times: 51 } },
  { settings: { ...input.settings, withinDays: 31 } },
  { settings: { ...watch, technologies: [] } },
])('refuses a signal with %j', (change) => {
  expect(accepts(change)).toBe(false);
});

test('a technology signal keeps its companies in the list it watches', () => {
  const signal = trackedSignalInputSchema.parse({ ...input, settings: watch });
  expect(signal.settings).toMatchObject({ technologies: ['zid'] });
  expect(accepts({ settings: { ...watch, sheetId: siteId } })).toBe(false);
});

test('leaves each list out once, and at most 20', () => {
  const read = (leaveOutSheetIds: readonly string[]) =>
    trackedSignalInputSchema.safeParse({ ...input, leaveOutSheetIds }).data?.leaveOutSheetIds;
  expect(read([siteId, siteId.toUpperCase(), sheetId])).toEqual([siteId, sheetId]);
  const many = Array.from(
    { length: 21 },
    (_, index) => `${siteId.slice(0, -2)}${String(index + 10)}`,
  );
  expect(read(many)).toBeUndefined();
});

test('a new signal carries the request that made it', () => {
  const requestId = '0199c3b0-0000-7000-8000-000000000003';
  expect(createTrackedSignalSchema.parse({ ...input, requestId })).toMatchObject({ requestId });
  expect(createTrackedSignalSchema.safeParse(input).success).toBe(false);
});
