import type { SignInAccounts } from '@swift-wing/shared';
import { cleanup, fireEvent, screen } from '@testing-library/react';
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

const choose = ({ name }: { name: string }) => fireEvent.click(screen.getByRole('radio', { name }));

test('warns only while another account is chosen, and announces it', () => {
  const news = openChooser({ ...old, audienceCount: 2, leavingCount: 3 });
  expect(news.textContent).toBe('');

  choose(other);
  expect(news.textContent).toBe(
    "2 audiences will be made again in this account. The old ones stay in Kestrel EMEA, and Swiftwing can't take anybody out of them any more. Delete them in Meta Ads Manager. 3 people in them may no longer be there, so do this soon.",
  );

  choose(old);
  expect(news.textContent).toBe('');
});

test('warns at once when the old account cannot be opened', () => {
  const news = openChooser({ ...old, audienceCount: 1, leavingCount: 0 }, [other]);

  expect(news.textContent).toMatch(/Delete it in Meta Ads Manager\.$/);
  expect(screen.getByText(/^This person can't open Kestrel EMEA\./)).toBeDefined();
});

test.each([
  ['no account was connected before', null],
  ['the old account has no audiences', { ...old, audienceCount: 0, leavingCount: 0 }],
])('says nothing when %s', (_, replacesAccount) => {
  const news = openChooser(replacesAccount);
  choose(other);
  expect(news.textContent).toBe('');
});
