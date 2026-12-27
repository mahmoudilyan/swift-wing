import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { readText, renderUi } from '../tests/render-ui.tsx';
import { AmountField } from './amount-field.tsx';
import type { AmountFieldProps } from './amount-field.tsx';
import { SearchField } from './search-field.tsx';
import { SelectField } from './select-field.tsx';
import { TextField } from './text-field.tsx';

const describe = (field: HTMLElement) =>
  (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join('');

test('a text field shows its note until there is an error', () => {
  const { rerender } = renderUi(<TextField label="Workspace name" note="Shown on invoices." />);
  const field = screen.getByRole('textbox', { name: 'Workspace name' });
  expect(describe(field)).toBe('Shown on invoices.');

  rerender(<TextField label="Workspace name" note="Shown on invoices." error="Add a name." />);

  expect(describe(field)).toBe('Add a name.');
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(screen.queryByText('Shown on invoices.')).toBe(null);
});

test('a required text field has no asterisk', () => {
  renderUi(<TextField label="Workspace name" required type="email" />);

  const field = screen.getByRole('textbox', { name: 'Workspace name' });
  expect(field.hasAttribute('required')).toBe(true);
  expect(field.getAttribute('type')).toBe('email');
  expect(readText()).toBe('Workspace name');
});

const moveOn = [
  { value: 'none', label: 'No match' },
  { value: 'any', label: 'No match or unverified' },
  { value: 'never', label: 'Never', disabled: true },
];

test('a select field offers its options and never clears the choice', () => {
  const change = vi.fn();
  renderUi(
    <SelectField
      label="Move on when"
      isLabelHidden
      options={moveOn}
      value="none"
      onChange={change}
    />,
  );
  const field = screen.getByRole('combobox', { name: 'Move on when' });

  fireEvent.click(field);
  fireEvent.click(screen.getByRole('option', { name: 'No match' }));
  expect(change).not.toHaveBeenCalled();

  fireEvent.click(field);
  fireEvent.click(screen.getByRole('option', { name: 'Never' }));
  expect(change).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('option', { name: 'No match or unverified' }));
  expect(change).toHaveBeenCalledExactlyOnceWith('any');
});

test('a select field shows an error in place of its note', () => {
  renderUi(
    <SelectField
      label="List"
      look="form"
      options={moveOn}
      value={null}
      onChange={vi.fn()}
      note="Where leads go."
      error="Choose a list."
    />,
  );

  expect(describe(screen.getByRole('combobox', { name: 'List' }))).toBe('Choose a list.');
});

test('a search field can be cleared and keeps focus', () => {
  const Search = () => {
    const [value, setValue] = useState('');
    return (
      <SearchField
        label="Search leads"
        placeholder="Search leads"
        value={value}
        onChange={setValue}
      />
    );
  };
  renderUi(<Search />);
  const field = screen.getByRole('searchbox', { name: 'Search leads' });
  expect(screen.queryByRole('button')).toBe(null);

  fireEvent.change(field, { target: { value: 'logistics' } });
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));

  expect(field).toHaveProperty('value', '');
  expect(document.activeElement).toBe(field);
});

test('a disabled search field cannot be cleared', () => {
  renderUi(
    <SearchField
      label="Search leads"
      placeholder="Search leads"
      value="logistics"
      onChange={vi.fn()}
      disabled
    />,
  );

  expect(screen.queryByRole('button', { name: 'Clear search' })).toBe(null);
});

function Amount({ onChange, value: first, ...rest }: AmountFieldProps) {
  const [value, setValue] = useState(first);
  return (
    <AmountField
      {...rest}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

test('an amount field accepts only digits and shows thousands', () => {
  const change = vi.fn();
  renderUi(<Amount label="Limit" unit="credits" value={800} onChange={change} name="limit" />);
  const field = screen.getByRole('textbox', { name: 'Limit credits' });

  fireEvent.change(field, { target: { value: '12a50' } });

  expect(change).toHaveBeenLastCalledWith(1250);
  expect(field).toHaveProperty('value', '1,250');
  expect(document.querySelector('input[name="limit"]')).toHaveProperty('value', '1250');

  fireEvent.change(field, { target: { value: '' } });
  expect(change).toHaveBeenLastCalledWith(null);
  expect(document.querySelector('input[name="limit"]')).toHaveProperty('value', '');
});

test('an amount field stops at its maximum', () => {
  const change = vi.fn();
  renderUi(<Amount label="Limit" value={1} max={500} onChange={change} error="Too much." />);
  const field = screen.getByRole('textbox', { name: 'Limit' });

  fireEvent.change(field, { target: { value: '900' } });

  expect(change).toHaveBeenLastCalledWith(500);
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(describe(field)).toBe('Too much.');
});

test('a disabled amount field is left out of its form', () => {
  renderUi(
    <form aria-label="Limits">
      <AmountField label="Limit" value={800} onChange={vi.fn()} name="limit" disabled />
    </form>,
  );

  expect(new FormData(screen.getByRole<HTMLFormElement>('form')).has('limit')).toBe(false);
});

test('an amount field with a hidden label keeps its name', () => {
  renderUi(
    <Amount label="Limit" isLabelHidden unit="credits" value={null} onChange={vi.fn()} disabled />,
  );

  expect(screen.getByRole('textbox', { name: 'Limit credits' }).hasAttribute('disabled')).toBe(
    true,
  );
});
