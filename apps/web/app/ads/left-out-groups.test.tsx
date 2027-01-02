import type { LeftOutGroup } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { LeftOutGroups } from './left-out-groups.tsx';

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(cleanup);

const countries = ['SA', null, 'DE', 'EG', 'FR', 'US', 'EU'];
const groups = countries.map((country, index): LeftOutGroup => ({
  country,
  reason: 'no_agreement',
  count: 90 - index,
}));

type Counts = Parameters<typeof LeftOutGroups>[0]['counts'];

function GroupsOf({ counts }: { counts: Counts }) {
  return (
    <SwiftwingProvider>
      <LeftOutGroups counts={counts} />
    </SwiftwingProvider>
  );
}

function show(...counts: Counts) {
  const { rerender } = render(<GroupsOf counts={counts} />);
  return (...later: Counts) => {
    rerender(<GroupsOf counts={later} />);
  };
}

const readItems = (name: string) =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map(({ textContent }) => textContent);

test('shows five groups, and the rest with one press', () => {
  show({ platform: 'meta', groups });
  const title = '609 leads are left out';
  expect(readItems(title)).toEqual([
    'Saudi Arabia 90 No date when they agreed',
    'Not known 89 No date when they agreed',
    'Germany 88 No date when they agreed',
    'Egypt 87 No date when they agreed',
    'France 86 No date when they agreed',
  ]);
  const more = screen.getByRole('button', { name: 'and 2 more groups' });
  expect(more.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(more);
  expect(readItems(title)).toHaveLength(7);
  expect(readItems(title)[6]).toBe('European Union 84 No date when they agreed');
  expect(screen.getByRole('button', { name: 'Show fewer' })).toBe(more);
});

test('shows a list for each platform that differs, and the link to the rules once', () => {
  show({ platform: 'linkedin', groups: groups.slice(0, 1) }, { platform: 'meta', groups: [] });
  expect(readItems('90 leads are left out at LinkedIn')).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'No leads are left out at Meta' })).toBeDefined();
  const link = screen.getByRole('link', { name: 'Why these rules? (opens in a new tab)' });
  expect(link.getAttribute('href')).toBe('/ads/rules');
  expect(link.getAttribute('target')).toBe('_blank');
});

test('a list stays open when other platforms share it after a tick', () => {
  const [linkedin, meta] = [
    { platform: 'linkedin' as const, groups },
    { platform: 'meta' as const, groups },
  ];
  const change = show(linkedin, meta);
  fireEvent.click(screen.getByRole('button', { name: 'and 2 more groups' }));
  change(linkedin, { ...meta, groups: groups.slice(0, 6) });
  expect(readItems('609 leads are left out at LinkedIn')).toHaveLength(7);
  expect(readItems('525 leads are left out at Meta')).toHaveLength(6);

  const [first] = screen.getAllByRole('button', { name: 'Show fewer' });
  if (first !== undefined) {
    fireEvent.click(first);
  }
  expect(readItems('609 leads are left out at LinkedIn')).toHaveLength(5);
  expect(readItems('525 leads are left out at Meta')).toHaveLength(6);
  change(linkedin, meta);
  expect(readItems('609 leads are left out at Meta and LinkedIn')).toHaveLength(7);
});

test('shows nothing when nothing was counted', () => {
  show();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('heading')).toBeNull();
});
