import type { ImportCheck } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startChoices } from './choose-columns.ts';
import { ColumnsStep } from './columns-step.tsx';

const withoutAgreement = { holdsAnswers: false, holdsDates: false, unclearDate: null };
const check: ImportCheck = {
  rowCount: 2,
  columns: [
    {
      index: 0,
      header: 'Name',
      example: 'Ada',
      target: { kind: 'field', field: 'name' },
      ...withoutAgreement,
    },
    {
      index: 1,
      header: 'Company',
      example: 'Acme',
      target: { kind: 'field', field: 'company' },
      ...withoutAgreement,
    },
    {
      index: 2,
      header: 'Consent date',
      example: '03/04/2026',
      target: { kind: 'new', name: 'Consent date' },
      holdsAnswers: false,
      holdsDates: true,
      unclearDate: '03/04/2026',
    },
  ],
};
const onImport = vi.fn();
const findGroup = (name: string) => screen.getByRole('radiogroup', { name });
const start = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Import 2 rows' }));
};

function Import() {
  const [choices, setChoices] = useState(startChoices('leads.csv', check));
  return (
    <SwiftwingProvider>
      <ColumnsStep
        check={check}
        choices={choices}
        error={undefined}
        fileName="leads.csv"
        isImporting={false}
        list={null}
        onBack={vi.fn()}
        onChange={setChoices}
        onClose={vi.fn()}
        onImport={onImport}
      />
    </SwiftwingProvider>
  );
}

beforeEach(() => {
  onImport.mockClear();
  vi.stubGlobal('matchMedia', (media: string) => ({
    ...{ media, matches: false },
    ...{ addEventListener: vi.fn(), removeEventListener: vi.fn() },
    ...{ addListener: vi.fn(), removeListener: vi.fn() },
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
});

afterEach(cleanup);

test('asks one question after the other, and sends the answers', () => {
  render(<Import />);
  start();
  expect(findGroup('What did these people agree to?').getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(
    screen.getByRole('radio', { name: 'Ads on social networks' }),
  );
  expect(screen.queryByRole('textbox', { name: 'How did they agree?' })).toBeNull();

  fireEvent.click(screen.getByRole('radio', { name: 'Ads on social networks' }));
  start();
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: '3 April' }));
  fireEvent.click(screen.getByRole('radio', { name: '4 March' }));
  start();
  const way = screen.getByRole('textbox', { name: 'How did they agree?' });
  expect(document.activeElement).toBe(way);
  expect(screen.getByText('Say how they agreed.')).toBeDefined();
  expect(onImport).not.toHaveBeenCalled();

  fireEvent.change(way, { target: { value: 'Tick box' } });
  start();
  expect(onImport).toHaveBeenCalledExactlyOnceWith(
    [
      { index: 0, target: { kind: 'field', field: 'name' } },
      { index: 1, target: { kind: 'field', field: 'company' } },
      { index: 2, target: { kind: 'field', field: 'agreed_to_ads_on' } },
    ],
    { purpose: 'ads', order: 'month_first', how: 'Tick box' },
  );
});

test('only emails says what is left out, and tells the server which columns they are', () => {
  render(<Import />);
  fireEvent.click(screen.getByRole('radio', { name: 'Only emails' }));

  expect(screen.getByRole('status').textContent).toBe(
    'We leave out Consent date, and store no agreement to ads.',
  );
  expect(screen.getByText('2 of 3 columns will be imported')).toBeDefined();
  expect(screen.getByRole('combobox', { name: 'Where Consent date goes' })).toHaveProperty(
    'value',
    'Leave out',
  );
  start();
  expect(onImport).toHaveBeenCalledExactlyOnceWith(
    [
      { index: 0, target: { kind: 'field', field: 'name' } },
      { index: 1, target: { kind: 'field', field: 'company' } },
      { index: 2, target: { kind: 'new', name: 'Consent date' } },
    ],
    { purpose: 'emails', order: null, how: null },
  );
});
