import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { renderUi } from '../tests/render-ui.tsx';
import { ActionRow } from './action-row.tsx';
import type { ActionRowProps } from './action-row.tsx';
import { Button } from './button.tsx';
import { DataTable } from './data-table.tsx';
import { Notice } from './notice.tsx';
import { PlatformRow } from './platform-row.tsx';
import { SelectField } from './select-field.tsx';
import { SignalChoice } from './signal-choice.tsx';
import { LoadingSignalRow, signalColumns, SignalHeader, SignalRow } from './signal-row.tsx';
import type { SignalRowProps } from './signal-row.tsx';
import { StatusBadge } from './status-badge.tsx';
import { RowLink } from './table-row.tsx';
import { listTrackedColumns, TrackedHeader, TrackedRow } from './tracked-row.tsx';
import type { TrackedRowProps } from './tracked-row.tsx';

const readStyles = (name: string) =>
  readFileSync(join(import.meta.dirname, `${name}.module.css`), 'utf8');

function showSignal(change: Partial<SignalRowProps> = {}) {
  renderUi(
    <DataTable label="Signals" columns={signalColumns}>
      <SignalHeader />
      <tbody>
        <SignalRow
          time="Today, 13:20"
          at="2026-12-28T13:20:00.000Z"
          company="Brightwater Cold"
          event="Viewed Pricing, 3 times in 7 days"
          source="Script on your site"
          status="done"
          words="Posted to Slack"
          link={(company) => <RowLink href="/signals/1">{company}</RowLink>}
          {...change}
        />
      </tbody>
    </DataTable>,
  );
  return screen.getAllByRole('row')[1] ?? document.body;
}

test('a signal says when, who, what, how and what came of it', () => {
  const row = showSignal();

  expect(screen.getAllByRole('columnheader').map(({ textContent }) => textContent)).toEqual([
    'When',
    'Company',
    'What happened',
    'How we know',
    'What Swiftwing did',
  ]);
  expect(within(row).getByRole('link', { name: 'Brightwater Cold' }).isConnected).toBe(true);
  expect(within(row).getByText('Today, 13:20').getAttribute('datetime')).toBe(
    '2026-12-28T13:20:00.000Z',
  );
  expect(within(row).getByText('Posted to Slack').isConnected).toBe(true);
  expect(within(row).queryByText('New')).toBe(null);
  expect(row.hasAttribute('data-selected')).toBe(false);
});

test('a new signal is marked, and the mark can be heard', () => {
  expect(within(showSignal({ isNew: true })).getByText('New').isConnected).toBe(true);
});

test('the signal whose story is open is selected', () => {
  expect(showSignal({ isSelected: true }).hasAttribute('data-selected')).toBe(true);
});

test('a signal about the wrong company is struck through', () => {
  const row = showSignal({ isWrong: true, status: 'none', words: 'Marked as wrong' });

  expect(within(row).getByText('Brightwater Cold').hasAttribute('data-wrong')).toBe(true);
  expect(readStyles('signal-row')).toMatch(/\[data-wrong\][^}]*line-through/u);
});

test('a failed signal has a way to put it right', () => {
  const fix = vi.fn();
  const row = showSignal({
    status: 'failed',
    words: 'Not posted, Slack signed out',
    fix: <Button onClick={fix}>Sign in again</Button>,
  });

  fireEvent.click(within(row).getByRole('button', { name: 'Sign in again' }));
  expect(fix).toHaveBeenCalledOnce();
});

test.each([
  ['running', 'Posting to Slack'],
  ['queued', 'On its way'],
  ['held', 'Held back, do not contact'],
  ['failed', 'Not posted'],
  ['capped', 'Held back, daily limit reached'],
  ['none', 'Nothing, only watching'],
] as const)('an action can be %s', (status, words) => {
  const badge = within(showSignal({ status, words })).getByText(words).parentElement;

  expect(badge?.dataset['status']).toBe(status);
  expect(badge?.querySelector('svg')?.isConnected).toBe(true);
});

test('an Arabic name keeps its own direction and does not turn the row around', () => {
  const row = showSignal({ company: 'متجر المثال' });

  expect(within(row).getByText('متجر المثال').tagName).toBe('BDI');
});

test('a row that loads holds the place of every column and says nothing', () => {
  const { container } = renderUi(
    <table>
      <tbody>
        <LoadingSignalRow index={9} />
      </tbody>
    </table>,
  );

  expect(container.querySelectorAll('td')).toHaveLength(signalColumns.length);
  expect(container.querySelector('tr')?.getAttribute('aria-hidden')).toBe('true');
});

function showTracked(change: Partial<TrackedRowProps> = {}, hasCredits = false) {
  renderUi(
    <DataTable label="Tracked" columns={listTrackedColumns(hasCredits)}>
      <TrackedHeader hasCredits={hasCredits} />
      <tbody>
        <TrackedRow
          name="Pricing page, twice in a week"
          watches="example.com"
          actions="Post to Slack"
          isOn
          onSwitch={vi.fn()}
          status="done"
          words="Live, 2 minutes ago"
          monthCount={1038}
          link={(name) => <RowLink href="/signals/1">{name}</RowLink>}
          {...change}
        />
      </tbody>
    </DataTable>,
  );
  return screen.getAllByRole('row')[1] ?? document.body;
}

test('a tracked signal can be turned off without opening it', () => {
  const turn = vi.fn();
  const row = showTracked({ onSwitch: turn });

  fireEvent.click(within(row).getByRole('switch', { name: /in use$/u }));
  expect(turn).toHaveBeenCalledExactlyOnceWith(false);
  expect(within(row).getByText('1,038').isConnected).toBe(true);
  expect(screen.queryByRole('columnheader', { name: 'Credits' })).toBe(null);
});

test('credits of a tracked signal have a column of their own', () => {
  const row = showTracked({ credits: '214' }, true);

  expect(screen.getByRole('columnheader', { name: 'Credits' }).isConnected).toBe(true);
  expect(within(row).getByText('214').isConnected).toBe(true);
});

test('a tracked signal that is off is quiet', () => {
  const row = showTracked({ isOn: false, status: 'paused', words: 'Off since 12 Dec' });

  expect(within(row).getByRole('switch')).toHaveProperty('checked', false);
  expect(within(row).getByText('Pricing page, twice in a week').hasAttribute('data-off')).toBe(
    true,
  );
});

test('a switch that is being saved cannot be pressed again, and keeps the focus', () => {
  const onSwitch = vi.fn();
  const control = within(showTracked({ isSwitching: true, onSwitch })).getByRole('switch');
  control.focus();
  fireEvent.click(control);

  expect(onSwitch).not.toHaveBeenCalled();
  expect(control.getAttribute('aria-busy')).toBe('true');
  expect(document.activeElement).toBe(control);
});

test.each([
  ['running', 'Checking 640 of 2,100'],
  ['queued', 'Waits for the website script'],
  ['failed', 'No visit since yesterday'],
  ['capped', 'Daily limit reached'],
] as const)('the last check of a tracked signal can be %s', (status, words) => {
  const badge = within(showTracked({ status, words })).getByText(words).parentElement;

  expect(badge?.dataset['status']).toBe(status);
});

test('a kind of signal says what it is, what it costs and where it leads', () => {
  renderUi(
    <SignalChoice
      href="/signals/new/page"
      icon="website"
      name="Visits a page"
      note="Pricing, a product, or any page you pick"
      end="No credits"
    />,
  );

  const link = screen.getByRole('link', { name: /^Visits a page.*No credits$/u });
  expect(link.getAttribute('href')).toBe('/signals/new/page');
  expect(link.hasAttribute('data-locked')).toBe(false);
});

test('a kind that needs something first can still be pressed', () => {
  renderUi(
    <SignalChoice
      href="/settings/website-script"
      icon="website"
      name="Visits a page"
      note="Needs the script on your website"
      end="Set it up"
      isLocked
    />,
  );

  expect(screen.getByRole('link', { name: /Set it up$/u }).hasAttribute('data-locked')).toBe(true);
});

test('a kind of signal can be a button', () => {
  const press = vi.fn();
  renderUi(
    <SignalChoice
      component="button"
      icon="form"
      name="Sends a form"
      note="Names the person"
      end="2 in use"
      onClick={press}
    />,
  );

  const button = screen.getByRole('button', { name: /2 in use$/u });
  fireEvent.click(button);
  expect(button.getAttribute('type')).toBe('button');
  expect(press).toHaveBeenCalledOnce();
});

function showAction(change: Partial<Omit<ActionRowProps, 'icon' | 'logo'>> = {}) {
  renderUi(
    <ActionRow logo="slack" name="Post to Slack" checked={false} onChange={vi.fn()} {...change} />,
  );
  return screen.getByRole('checkbox', { name: 'Post to Slack' });
}

const channelField = (error?: string) => (
  <SelectField
    label="Channel"
    isLabelHidden
    placeholder="Choose a channel"
    options={[]}
    value={null}
    onChange={vi.fn()}
    error={error}
  />
);

test('pressing the name of an action ticks it', () => {
  const change = vi.fn();
  showAction({ onChange: change, target: channelField() });

  fireEvent.click(screen.getByText('Post to Slack'));
  expect(change).toHaveBeenCalledExactlyOnceWith(true);
  expect(screen.queryByRole('combobox')).toBe(null);
});

test('a ticked action shows the choice of where', () => {
  expect(showAction({ checked: true, target: channelField() })).toHaveProperty('checked', true);
  expect(screen.getByRole('combobox', { name: 'Channel' }).isConnected).toBe(true);
});

test('a ticked action without a place says what is missing', () => {
  showAction({ checked: true, target: channelField('Choose a channel.') });

  expect(screen.getByRole('combobox').getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('Choose a channel.').isConnected).toBe(true);
});

test('an action that is not connected offers to connect it', () => {
  const box = showAction({ disabled: true, action: <Button>Connect Slack</Button> });

  expect(box).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: 'Connect Slack' }).isConnected).toBe(true);
});

test('an action that was signed out stays ticked and says so', () => {
  const box = showAction({
    checked: true,
    note: 'Signed out on 23 December',
    isFailed: true,
    action: <Button>Sign in again</Button>,
  });

  expect(document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    'Signed out on 23 December',
  );
  expect(screen.getByText('Signed out on 23 December').hasAttribute('data-failed')).toBe(true);
});

const findPlatform = () => screen.getByText('HubSpot').closest('div');

test('a connected product opens its details and says it is connected', () => {
  renderUi(
    <PlatformRow
      logo="hubspot"
      name="HubSpot"
      note="Used by 3 workflows"
      isSelected
      link={(name) => <RowLink href="?open=hubspot">{name}</RowLink>}
      action={<StatusBadge status="done">Connected</StatusBadge>}
    />,
  );

  expect(screen.getByRole('link', { name: 'HubSpot' }).getAttribute('href')).toBe('?open=hubspot');
  expect(findPlatform()?.parentElement?.hasAttribute('data-selected')).toBe(true);
  expect(screen.getByText('Connected').isConnected).toBe(true);
});

test.each([
  ['Finish signing in, in the other window', false, false],
  ['Signed out on 23 December', true, false],
  ['Not connected. You need to be an admin there', true, false],
  ['Ask an admin to connect it', false, true],
])('a product can say "%s"', (note, isFailed, isLocked) => {
  renderUi(
    <PlatformRow
      icon="webhook"
      name="HubSpot"
      note={note}
      isFailed={isFailed}
      isLocked={isLocked}
      action={
        <Button isBusy={note.startsWith('Finish')} disabled={isLocked}>
          Connect
        </Button>
      }
    />,
  );

  expect(screen.getByText(note).hasAttribute('data-failed')).toBe(isFailed);
  expect(findPlatform()?.parentElement?.hasAttribute('data-locked')).toBe(isLocked);
  expect(screen.queryByRole('link')).toBe(null);
});

test.each([
  ['failed', true],
  ['capped', true],
  ['running', true],
  ['done', true],
  ['plain', false],
] as const)('a notice can be %s', (tone, hasIcon) => {
  const { container } = renderUi(<Notice tone={tone} title="Slack is back" />);

  expect(container.querySelector('svg') !== null).toBe(hasIcon);
});

test('what can be pressed answers to the pointer and to the keyboard', () => {
  const choice = readStyles('signal-choice');
  expect(choice).toMatch(/:hover \{[^}]*--sw-state-hover/u);
  expect(choice).toMatch(/:active \{[^}]*--sw-state-pressed/u);
  expect(choice).toMatch(/:focus-visible \{/u);
  expect(readStyles('platform-row')).toMatch(/\[data-linked\]:hover \{[^}]*--sw-state-hover/u);
  expect(readStyles('platform-row')).toMatch(/\[data-selected\] \{[^}]*--sw-state-selected/u);
  const row = readStyles('table-row');
  expect(row).toMatch(/:hover \{[^}]*--sw-state-hover/u);
  expect(row).toMatch(/:focus-visible::after \{[^}]*--sw-state-focus/u);
});
