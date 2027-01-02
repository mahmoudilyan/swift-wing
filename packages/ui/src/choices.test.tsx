import { fireEvent, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { renderUi } from '../tests/render-ui.tsx';
import { Checkbox } from './checkbox.tsx';
import { Chip } from './chip.tsx';
import { ChoiceRow } from './choice-row.tsx';
import { ColumnChoices } from './column-choices.tsx';
import { OptionList } from './option-list.tsx';
import { PlatformRow } from './platform-row.tsx';
import { SegmentedControl } from './segmented-control.tsx';
import { Switch } from './switch.tsx';

const describedBy = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(', ');

test('a checkbox reports what it changes to', () => {
  const change = vi.fn();
  renderUi(<Checkbox label="Select all" isLabelHidden checked={false} onChange={change} />);

  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));

  expect(change).toHaveBeenCalledExactlyOnceWith(true);
});

test('a mixed checkbox says so', () => {
  renderUi(<Checkbox label="Select all" checked={false} isMixed onChange={vi.fn()} />);

  expect(screen.getByRole('checkbox', { name: 'Select all' })).toHaveProperty(
    'indeterminate',
    true,
  );
});

test('pressing anywhere on a choice row changes it once', () => {
  const change = vi.fn();
  renderUi(<ChoiceRow label="No match" count={1200} checked={false} onChange={change} />);

  fireEvent.click(screen.getByText('1,200'));

  expect(change).toHaveBeenCalledExactlyOnceWith(true);
  expect(describedBy(screen.getByRole('checkbox', { name: 'No match' }))).toBe('1,200');
});

test('an option list chooses one option and explains each', () => {
  const change = vi.fn();
  renderUi(
    <OptionList
      label="What to find"
      value="email"
      onChange={change}
      options={[
        { value: 'email', name: 'Work email' },
        { value: 'phone', name: 'Phone', note: 'Needs a company', end: 'Up to 15' },
        { value: 'title', name: 'Job title', disabled: true },
      ]}
    />,
  );

  expect(screen.getByRole('radiogroup', { name: 'What to find' }).isConnected).toBe(true);
  expect(screen.getByRole('radio', { checked: true })).toBe(
    screen.getByRole('radio', { name: 'Work email' }),
  );
  const phone = screen.getByRole('radio', { name: 'Phone' });
  expect(describedBy(phone)).toBe('Needs a company, Up to 15');
  expect(screen.getByRole('radio', { name: 'Job title' }).hasAttribute('disabled')).toBe(true);

  fireEvent.click(phone);
  expect(change).toHaveBeenCalledExactlyOnceWith('phone');
});

test('an option list says what is wrong with the group', () => {
  const list = (error?: string) => (
    <OptionList
      label="What they agreed to"
      value={null}
      error={error}
      onChange={vi.fn()}
      options={[{ value: 'ads', name: 'Ads' }]}
    />
  );
  const { rerender } = renderUi(list('Choose what they agreed to.'));
  const group = screen.getByRole('radiogroup', { name: 'What they agreed to' });

  expect(group.getAttribute('aria-invalid')).toBe('true');
  expect(describedBy(group)).toBe('Choose what they agreed to.');

  rerender(list());
  expect(group.hasAttribute('aria-invalid')).toBe(false);
  expect(group.hasAttribute('aria-describedby')).toBe(false);
});

test('a switch is named by what it turns on, not by On or Off', () => {
  const change = vi.fn();
  renderUi(<Switch label="Enrich new leads" checked onChange={change} />);
  const control = screen.getByRole('switch', { name: 'Enrich new leads' });
  expect(control).toHaveProperty('checked', true);
  expect(screen.getByText('On').getAttribute('aria-hidden')).toBe('true');

  fireEvent.click(control);

  expect(change).toHaveBeenCalledExactlyOnceWith(false);
});

test('a segmented control is a named group of choices', () => {
  const change = vi.fn();
  renderUi(
    <SegmentedControl
      label="Where from"
      value="new"
      onChange={change}
      options={[
        { value: 'new', label: 'New people' },
        { value: 'own', label: 'Your leads' },
      ]}
    />,
  );
  expect(screen.getByRole('radiogroup', { name: 'Where from' }).isConnected).toBe(true);

  fireEvent.click(screen.getByRole('radio', { name: 'Your leads' }));

  expect(change).toHaveBeenCalledExactlyOnceWith('own');
});

test('a chip names what its cross removes', () => {
  const remove = vi.fn();
  const { rerender } = renderUi(<Chip onRemove={remove}>Plant manager</Chip>);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Plant manager' }));
  expect(remove).toHaveBeenCalledOnce();

  rerender(<Chip>Plant manager</Chip>);

  expect(screen.queryByRole('button')).toBe(null);
});

test('a platform row can be chosen by pressing its name', () => {
  const change = vi.fn();
  renderUi(
    <PlatformRow
      logo="linkedin"
      name="LinkedIn"
      note="Matches by work email"
      choice={{ checked: false, onChange: change }}
    />,
  );

  fireEvent.click(screen.getByText('LinkedIn'));

  expect(change).toHaveBeenCalledExactlyOnceWith(true);
  expect(describedBy(screen.getByRole('checkbox', { name: 'LinkedIn' }))).toBe(
    'Matches by work email',
  );
});

test('a platform row says what is wrong with its choice', () => {
  renderUi(
    <>
      <PlatformRow
        logo="meta"
        name="Meta"
        note="Kestrel Robotics"
        choice={{ checked: false, onChange: vi.fn(), describedBy: 'problem', isInvalid: true }}
      />
      <p id="problem">Choose where to send it.</p>
    </>,
  );

  const checkbox = screen.getByRole('checkbox', { name: 'Meta' });
  expect(checkbox.getAttribute('aria-invalid')).toBe('true');
  expect(describedBy(checkbox)).toBe('Kestrel Robotics, Choose where to send it.');
});

test('a choice row can say its count in words, and point at more', () => {
  renderUi(
    <>
      <ChoiceRow
        label="Work email"
        count="None yet"
        describedBy="more"
        checked
        onChange={vi.fn()}
      />
      <p id="more">Choose at least one.</p>
    </>,
  );

  expect(describedBy(screen.getByRole('checkbox', { name: 'Work email' }))).toBe(
    'None yet, Choose at least one.',
  );
});

const columnGroups = [
  {
    name: 'People',
    choices: [
      { value: 'email', name: 'Work email', note: 'Needs a name', price: 'Up to 2 credits' },
      { value: 'phone', name: 'Phone', note: 'Already in this list', price: null },
    ],
  },
  {
    name: 'Social and Ads',
    choices: [{ value: 'tiktok', name: 'TikTok', note: 'Needs a website', price: 'Free' }],
  },
];

test('a column that can be added says what it needs and costs, and opens when pressed', () => {
  const choose = vi.fn();
  renderUi(<ColumnChoices groups={columnGroups} onChoose={choose} />);

  const email = screen.getByRole('button', { name: /Work email.*Needs a name.*Up to 2 credits/ });
  fireEvent.click(email);
  expect(choose).toHaveBeenCalledExactlyOnceWith('email');
  expect(screen.getByRole('region', { name: 'Social and Ads' }).textContent).toContain('TikTok');
});

test('a column that cannot be added stays in its place without being a button', () => {
  renderUi(<ColumnChoices groups={columnGroups} onChoose={vi.fn()} />);

  expect(screen.queryByRole('button', { name: /Phone/ })).toBeNull();
  expect(screen.getByText('Already in this list').isConnected).toBe(true);
});

test('arrow keys, Home and End move through the columns that can be added', () => {
  renderUi(<ColumnChoices groups={columnGroups} onChoose={vi.fn()} />);
  const [email, tiktok] = screen.getAllByRole('button');
  const press = (key: string) => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key });
    return document.activeElement;
  };

  email?.focus();
  expect(press('ArrowDown')).toBe(tiktok);
  expect(press('ArrowDown')).toBe(tiktok);
  expect(press('ArrowUp')).toBe(email);
  expect(press('End')).toBe(tiktok);
  expect(press('Home')).toBe(email);
});
