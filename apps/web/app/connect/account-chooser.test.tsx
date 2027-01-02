import type { SignInAccounts } from '@swift-wing/shared';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { showPage, standInForBrowser } from '../../tests/show-page.tsx';
import { AccountChooser } from './account-chooser.tsx';

beforeEach(standInForBrowser);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const old = { id: '1', name: 'Kestrel EMEA' };
const other = { id: '2', name: 'Kestrel America' };
const open = { currency: 'EUR', unusable: null };

function openChooser(replacesAccount: SignInAccounts['replacesAccount'], accounts = [old, other]) {
  const offer: SignInAccounts = {
    platform: 'meta',
    personName: 'Ines Falk',
    replacesAccount,
    accounts: accounts.map((account) => ({ ...account, ...open })),
  };
  const Page = () => <AccountChooser error={undefined} offer={offer} returnTo="/ads" />;
  showPage([{ path: 'choose', Component: Page }], '/choose');
  return screen.getByRole('status');
}

const one = { audienceCount: 1, stayingCount: 1, leavingCount: 0 };
const describe = (role: 'button' | 'group', name: string) => {
  const id = screen.getByRole(role, { name }).getAttribute('aria-describedby');
  return id === null ? null : document.getElementById(id)?.textContent;
};
const choose = ({ name }: { name: string }) => fireEvent.click(screen.getByRole('radio', { name }));

test('warns only while another account is chosen, and announces it', () => {
  const news = openChooser({ ...old, audienceCount: 2, stayingCount: 2, leavingCount: 3 });
  expect(news.textContent).toBe('');

  choose(other);
  expect(news.textContent).toBe(
    "2 audiences will be made again in this account. The old ones stay in Kestrel EMEA, and Swiftwing can't take anybody out of them any more. Delete them in Meta Ads Manager. 3 people in them may no longer be there, so do this soon.",
  );

  choose(old);
  expect(news.textContent).toBe('');
});

test('warns at once when the old account cannot be opened', () => {
  const news = openChooser({ ...old, ...one }, [other]);

  expect(news.textContent).toMatch(/Delete it in Meta Ads Manager\.$/);
  expect(screen.getByText(/^This person can't open Kestrel EMEA\./)).toBeDefined();
});

test('the warning belongs to the accounts and to the button that connects', () => {
  const news = openChooser({ ...old, ...one });
  expect([describe('group', 'Ad accounts'), describe('button', 'Connect account')]).toEqual([
    null,
    null,
  ]);

  choose(other);
  expect(news.textContent).not.toBe('');
  expect(describe('group', 'Ad accounts')).toBe(news.textContent);
  expect(describe('button', 'Connect account')).toBe(news.textContent);
});

test('a long list starts at the search, inside the group that has the warning', () => {
  const many = Array.from({ length: 7 }, (_, index) => ({
    id: `9${index}`,
    name: `Shop ${index}`,
  }));
  const news = openChooser({ ...old, ...one }, many);

  const group = screen.getByRole('group', { name: 'Ad accounts' });
  expect(document.activeElement).toBe(within(group).getByRole('searchbox'));
  expect(news.textContent).not.toBe('');
  expect(describe('group', 'Ad accounts')).toBe(news.textContent);
});

test('the account of before is chosen first, and the chosen one stays in sight', () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const news = openChooser({ ...old, ...one }, [other, old]);
  const radio = ({ name }: { name: string }) => screen.getByRole('radio', { name });

  expect(screen.getByRole('radio', { checked: true })).toBe(radio(old));
  expect(news.textContent).toBe('');
  expect(scroll.mock.contexts).toEqual([radio(old)]);

  choose(other);
  expect(scroll.mock.contexts).toEqual([radio(old), radio(other)]);

  choose(old);
  expect(scroll.mock.calls).toHaveLength(2);
});

test('a long list opens at its search, which has the focus, not at the chosen account', () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const many = Array.from({ length: 7 }, (_, index) => ({ id: `9${index}`, name: `S ${index}` }));
  openChooser({ ...old, ...one }, [...many, old]);

  const search = screen.getByRole('searchbox');
  expect(screen.getByRole('radio', { checked: true })).toBe(
    screen.getByRole('radio', { name: old.name }),
  );
  expect(scroll.mock.contexts).toEqual([search]);
  expect(document.activeElement).toBe(search);
});

test.each([
  ['no account was connected before', null],
  [
    'the old account has no audiences',
    { ...old, audienceCount: 0, stayingCount: 0, leavingCount: 0 },
  ],
])('says nothing when %s', (_, replacesAccount) => {
  const news = openChooser(replacesAccount);
  choose(other);
  expect(news.textContent).toBe('');
});
