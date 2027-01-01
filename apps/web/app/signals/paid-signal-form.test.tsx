import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { answerWith, standInForBrowser } from '../../tests/show-page.tsx';
import { oneList, press, showSignalForm, type } from '../../tests/show-signal-form.tsx';
import {
  createOptions,
  createPreview,
  exampleNow,
  fundingTracked,
  hiringTracked,
  listId,
  writeId,
} from '../../tests/signal-example.ts';

vi.mock('@clerk/react-router', () => ({ getToken: () => Promise.resolve(null) }));
vi.mock('../use-time-zone.ts', () => ({ useTimeZone: () => 'UTC' }));

beforeEach(() => {
  vi.setSystemTime(exampleNow);
  standInForBrowser();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('a paid signal shows its price and its limit, and saves the limit', async () => {
  const sent = answerWith({ save: {} });
  await showSignalForm(`/signals/${hiringTracked.id}`, { signal: hiringTracked });
  const cost = within(screen.getByRole('region', { name: 'What it costs' }));
  expect(cost.getByText('Each job post')).toBeDefined();
  expect(cost.getByText('0.1 credits')).toBeDefined();
  expect(cost.getByText('10 credits')).toBeDefined();
  type('Credits a month', '');
  press('Save');
  expect(await screen.findByText('Enter 0.1 to 10,000 credits.')).toBeDefined();
  expect(cost.queryByText('10 credits')).toBeNull();
  type('Credits a month', '25.5');
  expect(cost.getByText('25.5 credits')).toBeDefined();
  press('Save');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent).toMatchObject([{ intent: 'save', signal: { monthlyLimitMicros: 255_000 } }]);
});

test('a hiring signal asks for words and where to look, and says who is watched', async () => {
  const sent = answerWith({ create: { value: { id: writeId(211) } } });
  await showSignalForm('/signals/new/job', { options: createOptions({ lists: oneList }) });
  expect(
    screen.getByText(
      '84 companies are watched. 3 companies have no website address and are not watched.',
    ),
  ).toBeDefined();
  expect(screen.getByRole('heading', { name: 'It starts with the next job post' })).toBeDefined();
  press('Start tracking');
  expect(await screen.findByText('Enter 1 to 20 job titles or words.')).toBeDefined();
  expect(sent).toEqual([]);

  const field = screen.getByLabelText('Job titles or words', { selector: 'input' });
  field.focus();
  for (const words of ['Head of Sales', 'مدير مبيعات']) {
    fireEvent.change(field, { target: { value: words } });
    fireEvent.keyDown(field, { key: 'Enter' });
  }
  expect(screen.getByRole('button', { name: 'Remove Head of Sales' })).toBeDefined();
  expect(screen.getByLabelText('Signal name')).toHaveProperty(
    'value',
    'Hires for Head of Sales or 1 more',
  );
  press('Start tracking');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent).toMatchObject([
    {
      signal: {
        settings: {
          ...{ kind: 'job_posted', sheetId: listId, lookIn: 'title' },
          words: ['Head of Sales', 'مدير مبيعات'],
        },
        monthlyLimitMicros: 100_000,
      },
    },
  ]);
});

test('a signal about rounds asks for the amount only when it matters', async () => {
  const sent = answerWith({ create: { value: { id: writeId(212) } } });
  await showSignalForm('/signals/new/funding', { options: createOptions({ lists: oneList }) });
  expect(screen.queryByLabelText('Amount from US dollars')).toBeNull();
  fireEvent.click(screen.getByLabelText('Which rounds', { selector: 'input' }));
  fireEvent.click(await screen.findByText('From an amount up'));
  press('Start tracking');
  expect(await screen.findByText('Enter an amount in US dollars.')).toBeDefined();
  expect(sent).toEqual([]);

  type('Amount from US dollars', '10000000');
  expect(screen.getByLabelText('Signal name')).toHaveProperty(
    'value',
    'Raises $10 million or more',
  );
  press('Start tracking');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent).toMatchObject([
    {
      signal: {
        settings: { kind: 'funding_raised', sheetId: listId, amountFrom: 10_000_000 },
        monthlyLimitMicros: 100_000,
      },
    },
  ]);
});

test('a round has its own price, and a free signal has neither price nor limit', async () => {
  answerWith({ preview: { value: createPreview() } });
  await showSignalForm(`/signals/${fundingTracked.id}`, { signal: fundingTracked });
  expect(screen.getByText('Each round')).toBeDefined();
  expect(screen.getByText('1 credit')).toBeDefined();
  expect(screen.getByRole('heading', { name: 'It starts with the next round' })).toBeDefined();
  cleanup();
  await showSignalForm(`/signals/${writeId(201)}`);
  expect(screen.queryByLabelText('Credits a month')).toBeNull();
  expect(screen.queryByRole('region', { name: 'What it costs' })).toBeNull();
});
