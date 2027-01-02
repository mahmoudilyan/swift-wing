import type { ImportCheck } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startChoices } from './choose-columns.ts';
import { ColumnsStep } from './columns-step.tsx';

const withoutAgreement = {
  holdsAnswers: false,
  holdsDates: false,
  noCount: 0,
  refusalCount: null,
  unclearDate: null,
};
const consent: ImportCheck = {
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
      noCount: 0,
      refusalCount: 0,
      unclearDate: '03/04/2026',
    },
  ],
};
const onImport = vi.fn();
const findGroup = (name: string) => screen.getByRole('radiogroup', { name });
const start = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Import 2 rows' }));
};

type OpenedList = ComponentProps<typeof ColumnsStep>['list'];

function Import({ check, list = null }: { check: ImportCheck; list?: OpenedList }) {
  const [choices, setChoices] = useState(startChoices('leads.csv', check));
  return (
    <SwiftwingProvider>
      <ColumnsStep
        check={check}
        choices={choices}
        error={undefined}
        fileName="leads.csv"
        isImporting={false}
        list={list}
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
  render(<Import check={consent} />);
  start();
  expect(findGroup('What did these people agree to?').getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(
    screen.getByRole('radio', { name: 'Ads on social networks' }),
  );
  expect(screen.queryByRole('textbox', { name: 'How did they agree?' })).toBeNull();

  fireEvent.click(screen.getByRole('radio', { name: 'Ads on social networks' }));
  expect(screen.getByRole('status').textContent).toBe(
    'We use Consent date as the day when they agreed.',
  );
  expect(findGroup('How should we read 03/04/2026?').hasAttribute('aria-invalid')).toBe(false);
  expect(screen.getByText('For example: Tick box in our plugin, with a link to it')).toBeDefined();
  expect(screen.queryByText('Say how they agreed.')).toBeNull();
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
    { purpose: 'ads', order: 'month_first', how: 'Tick box', ignored: [] },
  );
});

test('only emails says what is left out, and tells the server which columns they are', () => {
  render(<Import check={consent} />);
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
    { purpose: 'emails', order: null, how: null, ignored: [] },
  );
});

test('asks which column has the day, and lets somebody untick a column about consent', () => {
  const [name, company, date] = consent.columns;
  const columns = [name, company, date]
    .filter((column) => column !== undefined)
    .map((column) => ({ ...column, unclearDate: null }));
  const more = {
    ...consent,
    columns: [
      ...columns,
      {
        ...{ index: 3, header: 'Opt-in date', example: '2026-04-03', unclearDate: null },
        ...{ holdsAnswers: true, holdsDates: true, noCount: 0, refusalCount: 0 },
        target: { kind: 'new' as const, name: 'Opt-in date' },
      },
      {
        ...{ index: 4, header: 'SMS opt-in', example: 'No', unclearDate: null },
        ...{ holdsAnswers: false, holdsDates: false, noCount: 2, refusalCount: 2 },
        target: { kind: 'new' as const, name: 'SMS opt-in' },
      },
    ],
  };
  render(<Import check={more} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Ads on social networks' }));
  start();

  const question = findGroup('Which column says when they agreed to ads?');
  expect(question.getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('Choose a column.')).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Consent date' }));
  expect(onImport).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('radio', { name: 'Opt-in date' }));
  expect(screen.getByRole('combobox', { name: 'Where Opt-in date goes' })).toHaveProperty(
    'value',
    'Agreed to ads on',
  );
  const group = screen.getByRole('group', {
    name: 'These columns can take a date away. Untick one that is not about ads.',
  });
  expect(
    within(group)
      .getAllByRole<HTMLInputElement>('checkbox')
      .map(({ checked, labels }) => [labels?.[0]?.textContent, checked]),
  ).toEqual([
    ['Consent date: 0 rows', true],
    ['SMS opt-in: up to 2 rows', true],
  ]);
  fireEvent.click(screen.getByRole('checkbox', { name: 'SMS opt-in: up to 2 rows' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'How did they agree?' }), {
    target: { value: 'Tick box' },
  });
  start();
  expect(onImport.mock.calls[0]?.[1]).toEqual({
    ...{ purpose: 'ads', order: null, how: 'Tick box', ignored: [4] },
  });

  fireEvent.click(screen.getByRole('radio', { name: 'None of these' }));
  expect(screen.getByRole('status').textContent).toBe(
    'We use no column as the day when they agreed, so we store no agreement to ads.',
  );
  expect(screen.queryByRole('checkbox')).toBeNull();
  start();
  expect(onImport.mock.calls[1]?.[1]).toMatchObject({ purpose: 'ads', ignored: [] });
});

test('says in singular words what one column does', () => {
  const dated = {
    ...consent,
    columns: [
      ...consent.columns.map((column) => ({ ...column, unclearDate: null })),
      {
        ...{ index: 3, header: 'Ads consent', example: '', unclearDate: null },
        ...{ holdsAnswers: false, holdsDates: false, noCount: 1, refusalCount: 1 },
        target: { kind: 'new' as const, name: 'Ads consent' },
      },
    ],
  };
  render(<Import check={dated} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Ads on social networks' }));

  const group = screen.getByRole('group', {
    name: 'This column can take a date away. Untick it if it is not about ads.',
  });
  expect(within(group).getAllByRole('checkbox')).toHaveLength(1);
  expect(
    screen.getByText(
      'An empty cell changes nothing. Any other cell takes the date of its row away, unless it clearly says that the person still agrees.',
    ).id,
  ).toBe(group.getAttribute('aria-describedby'));
});

test('says before the import that people in the list can lose their date', () => {
  const status = {
    ...{ index: 2, header: 'Status', example: 'Unsubscribed' },
    ...{ ...withoutAgreement, noCount: 1, refusalCount: 1 },
    target: { kind: 'new' as const, name: 'Status' },
  };
  const [name, company] = consent.columns.slice(0, 2);
  const columns = [name, company, status].filter((column) => column !== undefined);
  const dated = { id: 'date', name: 'Agreed to ads on', field: 'agreed_to_ads_on' as const };
  render(
    <Import
      check={{ rowCount: 2, columns }}
      list={{ id: 'list', name: 'Shops', columns: [dated] }}
    />,
  );

  const group = screen.getByRole('group', {
    name: 'This column can take a date away. Untick it if it is not about ads.',
  });
  expect(
    screen.getByText(
      'We take no date from this file. People who are already in this list lose their date when their row clearly says no or that they withdrew. A row that is older than their date changes nothing.',
    ).id,
  ).toBe(group.getAttribute('aria-describedby'));
  expect(screen.queryByRole('textbox', { name: 'How did they agree?' })).toBeNull();

  fireEvent.click(within(group).getByRole('checkbox', { name: 'Status: up to 1 row' }));
  start();
  expect(onImport.mock.calls[0]?.[1]).toEqual({
    ...{ purpose: 'ads', order: null, how: null, ignored: [2] },
  });
});
