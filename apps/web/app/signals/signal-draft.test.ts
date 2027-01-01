import type { TrackedSignal } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  createOptions,
  createTracked,
  customersId,
  exampleTracked,
  fundingTracked,
  hiringTracked,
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
  const job = { ...start, kind: 'job_posted' } as const;
  expect(suggestName(job)).toBe('Hires for a role');
  expect(suggestName({ ...job, words: ['Controls engineer', 'PLC'] })).toBe(
    'Hires for Controls engineer or 1 more',
  );
  const round = { ...start, kind: 'funding_raised' } as const;
  expect(suggestName(round)).toBe('Raises money');
  const fromAmount = { ...round, roundSize: 'from' } as const;
  expect(suggestName(fromAmount)).toBe('Raises money');
  expect(suggestName({ ...fromAmount, amountFrom: 5_000_000 })).toBe('Raises $5 million or more');
  expect(suggestName({ ...round, amountFrom: 5_000_000 })).toBe('Raises money');
  const meeting = { ...start, kind: 'meeting' } as const;
  expect(suggestName(meeting)).toBe('Books a meeting');
  expect(suggestName({ ...meeting, meetingChange: 'any' })).toBe('Books or cancels a meeting');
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
    hiringTracked,
    fundingTracked,
    createTracked({
      kind: 'meeting',
      settings: { kind: 'meeting', change: 'cancelled' },
    }),
    createTracked({
      leaveOutCustomers: true,
      actions: [
        { type: 'call_webhook', url: 'https://hooks.example/in' },
        { type: 'add_to_audience', audienceId: writeId(601) },
        { type: 'start_workflow', workflowId: writeId(502) },
      ],
    }),
  ]) {
    const { actions, leaveOutSheetIds, monthlyLimitMicros, mostPerDay } = signal;
    const { leaveOutCustomers, name, restDays, settings, sheetId } = signal;
    expect(checkDraft(readSignalDraft(signal, options)).input).toEqual({
      actions,
      leaveOutCustomers,
      leaveOutSheetIds,
      monthlyLimitMicros,
      mostPerDay,
      name,
      restDays,
      settings,
      sheetId,
    });
  }
});

test('only a paid signal needs a limit, of at least one signal', () => {
  const limited = (signal: TrackedSignal, creditsPerMonth: number | null) =>
    checkDraft({ ...readSignalDraft(signal, options), creditsPerMonth }).errors.creditsPerMonth;
  expect(startSignalDraft('job_posted', options).creditsPerMonth).toBe(10);
  expect(limited(createTracked(), null)).toBeUndefined();
  expect(limited(hiringTracked, 0.1)).toBeUndefined();
  expect(limited(hiringTracked, null)).toBe('Enter 0.1 to 10,000 credits.');
  expect(limited(fundingTracked, 0.9)).toBe('Enter 1 to 10,000 credits.');
  expect(limited(fundingTracked, 10_001)).toBe('Enter 1 to 10,000 credits.');
});

test('a round from an amount up needs the amount, and any round needs none', () => {
  const draft = { ...startSignalDraft('funding_raised', options), listId };
  const check = (change: Partial<typeof draft>) => checkDraft({ ...draft, ...change });
  expect(check({}).input?.settings).toEqual({
    kind: 'funding_raised',
    sheetId: listId,
    amountFrom: null,
  });
  expect(check({ amountFrom: 5 }).input?.settings).toMatchObject({ amountFrom: null });
  expect(check({ roundSize: 'from', amountFrom: 5 }).input?.settings).toMatchObject({
    amountFrom: 5,
  });
  for (const amountFrom of [null, 0]) {
    expect(check({ roundSize: 'from', amountFrom })).toEqual({
      input: undefined,
      errors: { amountFrom: 'Enter an amount in US dollars.' },
    });
  }
});

test('a list that fills itself can be watched for jobs, but takes no meetings', () => {
  expect(listReceivers('job_posted', options.lists)).toHaveLength(3);
  expect(listReceivers('meeting', options.lists)).toHaveLength(2);
});

test('counting waits for the rules, not for the steps', () => {
  const draft = { ...start, listId, chosen: ['find_email', 'post_to_slack'] } as const;
  expect(readPreviewRequest(start)).toBeUndefined();
  expect(readPreviewRequest(draft)?.actions).toEqual([{ type: 'find_email' }]);
  expect(readPreviewRequest(readSignalDraft(hiringTracked, options))).toBeUndefined();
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
