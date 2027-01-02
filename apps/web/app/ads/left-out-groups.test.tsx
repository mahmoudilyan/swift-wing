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

function show(...counts: Parameters<typeof LeftOutGroups>[0]['counts']) {
  render(
    <SwiftwingProvider>
      <LeftOutGroups counts={counts} />
    </SwiftwingProvider>,
  );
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

test('shows nothing when nothing was counted', () => {
  show();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('heading')).toBeNull();
});
