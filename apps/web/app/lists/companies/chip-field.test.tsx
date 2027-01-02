import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import { countryChoices, filterChoices, technologyChoices } from './chip-choices.ts';
import { ChipField } from './chip-field.tsx';

afterEach(cleanup);

function Field({ maximum = 3 }: { maximum?: number }) {
  const [values, setValues] = useState<string[]>([]);
  return (
    <ChipField
      label="Their website uses"
      placeholder="Salla"
      choices={technologyChoices}
      maximum={maximum}
      values={values}
      onChange={setValues}
    />
  );
}

function open(maximum?: number) {
  render(
    <SwiftwingProvider>
      <Field {...(maximum === undefined ? {} : { maximum })} />
    </SwiftwingProvider>,
  );
  const input = screen.getByRole('combobox', { name: 'Their website uses' });
  return {
    input,
    type: (value: string) => {
      fireEvent.change(input, { target: { value } });
    },
    press: (key: string) => {
      fireEvent.keyDown(input, { key, code: key });
    },
    chips: () =>
      screen
        .queryAllByRole('button', { name: /^Remove/ })
        .map((button) => button.getAttribute('aria-label')),
  };
}

test('finds a tool by its Arabic name and adds it with Enter', () => {
  const { chips, press, type } = open();
  type('سله');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Salla']);
  press('Enter');

  expect(chips()).toEqual(['Remove Salla']);
});

test('groups the tools and takes the last one back with Backspace', () => {
  const { chips, input, press, type } = open();
  fireEvent.click(input);
  expect(screen.getByText('Online stores')).toBeDefined();
  expect(screen.getByText('Pay in installments')).toBeDefined();
  type('zid');
  press('Enter');
  type('Tabby');
  fireEvent.blur(input);
  expect(chips()).toEqual(['Remove Zid', 'Remove Tabby']);
  press('Backspace');
  expect(chips()).toEqual(['Remove Zid']);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Zid' }));
  expect(chips()).toEqual([]);
  expect(document.activeElement).toBe(input);
});

test('says when a tool is not in the list or there are too many', () => {
  const { chips, input, press, type } = open(1);
  type('Unknown tool');
  press('Enter');
  expect(screen.getByText('Choose one from the list.')).toBeDefined();
  expect(input.getAttribute('aria-invalid')).toBe('true');
  type('salla');
  expect(input.getAttribute('aria-invalid')).toBeNull();
  press('Enter');
  type('zid');
  expect(screen.getByText('You can choose at most 1')).toBeDefined();
  press('Enter');
  expect(screen.getByText('Choose at most 1.')).toBeDefined();
  expect(chips()).toEqual(['Remove Salla']);
});

test.each([
  ['السعودية', 'Saudi Arabia'],
  ['UAE', 'United Arab Emirates'],
  ['ksa', 'Saudi Arabia'],
  ['kuw', 'Kuwait'],
])('finds a country by %s', (typed, name) => {
  expect(filterChoices(countryChoices, typed).map(({ label }) => label)).toContain(name);
});

test('an error from the form is read out beside the note', () => {
  render(
    <SwiftwingProvider>
      <ChipField
        label="Countries"
        placeholder="Germany"
        note="Every country"
        error="Choose at least one country."
        choices={countryChoices}
        maximum={3}
        values={[]}
        onChange={() => undefined}
      />
    </SwiftwingProvider>,
  );
  const input = screen.getByRole('combobox', { name: 'Countries' });
  const described = (input.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent);

  expect(described).toEqual(['Choose at least one country.', 'Every country']);
  expect(input.getAttribute('aria-invalid')).toBe('true');
});
