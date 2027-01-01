import { fireEvent, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { renderCells, renderUi } from '../tests/render-ui.tsx';
import { ColumnHeader } from './column-header.tsx';
import { DataTable } from './data-table.tsx';
import { EnrichedCell } from './enriched-cell.tsx';
import { TableCell } from './table-cell.tsx';
import { ChoiceCell, LogoCell, NumberCell, SelectAllHeader, SwitchCell } from './table-cells.tsx';
import { RowLink, TableRow } from './table-row.tsx';

test('a table is a named region the keyboard can scroll', () => {
  const { container } = renderUi(
    <DataTable
      label="Lists"
      columns={[
        { key: 'list', width: 336 },
        { key: 'leads', width: 96 },
      ]}
    >
      <tbody>
        <TableRow isSelected>
          <TableCell look="name">
            <RowLink href="/lists/1">Spring outbound</RowLink>
          </TableCell>
          <TableCell align="end">120</TableCell>
        </TableRow>
      </tbody>
    </DataTable>,
  );

  const region = screen.getByRole('region', { name: 'Lists' });
  expect(region.tabIndex).toBe(0);
  expect(within(region).getByRole('rowheader', { name: 'Spring outbound' }).isConnected).toBe(true);
  expect(screen.getByRole('table').style.minWidth).toBe('27rem');
  expect([...container.querySelectorAll('col')].map((column) => column.style.width)).toEqual([
    '',
    '6rem',
  ]);
});

test('a column header says how it is sorted and sorts on press', () => {
  const sort = vi.fn();
  renderCells(
    <>
      <ColumnHeader sort="descending" onSort={sort}>
        Leads
      </ColumnHeader>
      <ColumnHeader>Made from</ColumnHeader>
    </>,
  );

  expect(screen.getByRole('columnheader', { name: 'Leads' }).getAttribute('aria-sort')).toBe(
    'descending',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Leads' }));
  expect(sort).toHaveBeenCalledOnce();
  expect(
    within(screen.getByRole('columnheader', { name: 'Made from' })).queryByRole('button'),
  ).toBe(null);
});

test('a column header gives its menu the button that opened it', () => {
  const open = vi.fn();
  renderCells(
    <ColumnHeader icon="mail" progress="15 of 120" onOpenMenu={open} isMenuOpen>
      Work email
    </ColumnHeader>,
  );
  const button = screen.getByRole('button', { name: /^Work email\s*15 of 120$/ });

  fireEvent.click(button);

  expect(open).toHaveBeenCalledExactlyOnceWith(button);
  expect(button.getAttribute('aria-haspopup')).toBe('menu');
  expect(button.getAttribute('aria-expanded')).toBe('true');
});

test('a column without a visible name still has one', () => {
  renderCells(<ColumnHeader isNameHidden>Action</ColumnHeader>);

  expect(screen.getByRole('columnheader', { name: 'Action' }).isConnected).toBe(true);
});

test('a cell keeps its full text reachable when it is cut', () => {
  renderCells(
    <>
      <TableCell>Head of Operations and Logistics</TableCell>
      <TableCell look="cost">19</TableCell>
      <TableCell />
    </>,
  );

  const [title, cost, empty] = screen.getAllByRole('cell');
  expect(title?.title).toBe('Head of Operations and Logistics');
  expect(cost?.getAttribute('data-align')).toBe('end');
  expect(empty?.hasAttribute('title')).toBe(false);
});

test('an enriched cell shows the value over its status', () => {
  renderCells(
    <>
      <EnrichedCell value="j@example.com" status="done" note="Unverified" />
      <EnrichedCell status="running" />
      <EnrichedCell status="retrying" note="Try 2" />
      <EnrichedCell status="none" />
      <EnrichedCell />
    </>,
  );

  expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    'j@example.comUnverified',
    'Looking up',
    'Trying againTry 2',
    'No match',
    '',
  ]);
});

test('a failed cell can be tried again', () => {
  const retry = vi.fn();
  renderCells(<EnrichedCell status="failed" words="Timed out" onRetry={retry} />);

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

  expect(retry).toHaveBeenCalledOnce();
  expect(screen.getByText('Timed out').isConnected).toBe(true);
});

test('rows are selected one by one or all at once', () => {
  const select = vi.fn();
  const selectAll = vi.fn();
  renderCells(
    <>
      <SelectAllHeader label="Select all leads" checked={false} isMixed onChange={selectAll} />
      <NumberCell number={1} label="Select Judith Whitlock" isSelected onSelect={select} />
    </>,
  );

  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Judith Whitlock' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all leads' }));

  expect(select).toHaveBeenCalledExactlyOnceWith(false);
  expect(selectAll).toHaveBeenCalledExactlyOnceWith(true);
});

test('cells hold logos, switches and choices with names', () => {
  renderCells(
    <>
      <LogoCell logo="hubspot" name="HubSpot" />
      <SwitchCell label="Use Hunter" checked onChange={vi.fn()} />
      <ChoiceCell
        label="Move on from Hunter when"
        options={[{ value: 'none', label: 'No match' }]}
        value="none"
        onChange={vi.fn()}
      />
    </>,
  );

  expect(screen.getByRole('cell', { name: 'HubSpot' }).title).toBe('HubSpot');
  expect(screen.getByRole('switch', { name: 'Use Hunter' }).isConnected).toBe(true);
  expect(screen.getByRole('combobox', { name: 'Move on from Hunter when' })).toHaveProperty(
    'value',
    'No match',
  );
});

test('a number stands at the end of a cell, and its status at the start', () => {
  renderCells(
    <>
      <EnrichedCell align="end" value="24,310" />
      <EnrichedCell align="end" status="none" words="No match" />
    </>,
  );
  const [count, status] = screen.getAllByRole('cell');
  expect(count?.dataset['align']).toBe('end');
  expect(status?.dataset['align']).toBe('start');
});
