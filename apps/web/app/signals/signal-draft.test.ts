import { expect, test } from 'vitest';
import {
  createOptions,
  createTracked,
  customersId,
  exampleTracked,
  listId,
  liveListId,
  shutOutPreview,
  siteId,
  writeId,
} from '../../tests/signal-example.ts';
import {
  checkDraft,
  listReceivers,
  readPreviewRequest,
  readSignalDraft,
  relaxDraft,
  startSignalDraft,
  suggestName,
} from './signal-draft.ts';

const options = createOptions();
const start = startSignalDraft('page_viewed', options);

test('the only website is chosen, and a list that fills itself cannot take companies', () => {
  expect(start.siteId).toBe(siteId);
  expect(start.listId).toBeNull();
  expect(listReceivers('page_viewed', options.lists).map(({ id }) => id)).not.toContain(liveListId);
  expect(listReceivers('technology_changed', options.lists)).toHaveLength(3);
});

test('each kind suggests its own name', () => {
  expect(suggestName(start)).toBe('Pricing page, twice in 7 days');
  expect(suggestName({ ...start, pathContains: '', times: 1 })).toBe('Any page');
  expect(suggestName({ ...start, times: 3, withinDays: 1 })).toBe('Pricing page, 3 times in a day');
  expect(suggestName({ ...start, kind: 'form_sent', pathContains: '/demo' })).toBe(
    'Sends a form on /demo',
  );
  const tool = { ...start, kind: 'technology_changed' } as const;
  expect(suggestName(tool)).toBe('Starts using a tool');
  expect(suggestName({ ...tool, technologies: ['zid', 'salla'], change: 'any' })).toBe(
    'Starts or stops using Zid or 1 more',
  );
});

test('a draft that is not finished names every field to fix', () => {
  const { errors, input } = checkDraft({
    ...start,
    siteId: null,
    times: null,
    restDays: 400,
    name: ' ',
    chosen: ['call_webhook', 'post_to_slack'],
    url: 'example.com',
  });
  expect(input).toBeUndefined();
  expect(errors).toEqual({
    siteId: 'Choose a website.',
    times: 'Enter 1 to 50 visits.',
    listId: 'Choose a list.',
    restDays: 'Enter 0 to 90 days.',
    name: 'Enter a name.',
    post_to_slack: 'Choose a channel.',
    call_webhook: 'Enter an address that starts with https://.',
  });
});

test('a saved signal opens and saves the same, whatever its kind', () => {
  for (const signal of [
    ...exampleTracked,
    createTracked({
      actions: [
        { type: 'call_webhook', url: 'https://hooks.example/in' },
        { type: 'add_to_audience', audienceId: writeId(601) },
        { type: 'start_workflow', workflowId: writeId(502) },
      ],
    }),
  ]) {
    const { actions, leaveOutSheetIds, mostPerDay, name, restDays, settings, sheetId } = signal;
    expect(checkDraft(readSignalDraft(signal, options)).input).toEqual({
      actions,
      leaveOutSheetIds,
      mostPerDay,
      name,
      restDays,
      settings,
      sheetId,
    });
  }
});

test('counting waits for the rules, not for the steps', () => {
  const draft = { ...start, listId, chosen: ['find_email', 'post_to_slack'] } as const;
  expect(readPreviewRequest(start)).toBeUndefined();
  expect(readPreviewRequest(draft)?.actions).toEqual([{ type: 'find_email' }]);
});

test('relaxing takes over the rules that were tried', () => {
  const { shutOut } = shutOutPreview;
  expect(shutOut).not.toBeNull();
  const draft = { ...start, times: 20, leaveOutSheetIds: [customersId] };
  expect({ ...draft, ...(shutOut === null ? {} : relaxDraft(shutOut)) }).toMatchObject({
    times: 2,
    leaveOutSheetIds: [],
  });
});
