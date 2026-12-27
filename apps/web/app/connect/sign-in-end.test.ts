import { expect, test } from 'vitest';
import { findEndAddress, findParentAddress, readSignInProblem } from './sign-in-end.ts';

const id = '0193b4c0-0000-7000-8000-000000000001';

test.each([
  [{ outcome: 'connected', returnTo: '/ads' }, '/ads?connected=linkedin'],
  [{ outcome: 'cancelled', returnTo: `/ads/${id}` }, `/ads/${id}`],
  [{ outcome: 'choose_account', returnTo: '/ads', signInId: id }, `/ads/connect/${id}`],
  [
    { outcome: 'choose_account', returnTo: `/ads/new?list=${id}`, signInId: id },
    `/ads/new/connect/${id}?list=${id}`,
  ],
  [
    { outcome: 'connected', returnTo: `/ads/new?list=${id}` },
    `/ads/new?list=${id}&connected=linkedin`,
  ],
  [
    { outcome: 'failed', returnTo: '/ads', problem: 'sign_in_expired' },
    '/ads?failed=linkedin&problem=sign_in_expired',
  ],
  [
    { outcome: 'failed', problem: 'other_workspace' },
    '/settings/connected-accounts?failed=linkedin&problem=other_workspace',
  ],
] as const)('%j ends at %s', (end, address) => {
  expect(findEndAddress({ platform: 'linkedin', ...end })).toBe(address);
});

test.each([
  ['/ads/connect', '', '/ads'],
  [`/ads/connect/${id}`, '', '/ads'],
  [`/ads/new/connect/${id}`, `?list=${id}&connected=meta`, `/ads/new?list=${id}`],
  [`/ads/new/connect/${id}`, '?list=elsewhere', '/ads/new'],
  [`/settings/connected-accounts/connect/${id}`, '', '/settings/connected-accounts'],
])('the dialog at %s%s belongs to %s', (pathname, search, parent) => {
  expect(findParentAddress({ pathname, search })).toBe(parent);
});

test('an answer without a known reason is still a problem', () => {
  expect(readSignInProblem('platform_unreachable')).toBe('platform_unreachable');
  expect(readSignInProblem('teapot')).toBe('unknown');
  expect(readSignInProblem(undefined)).toBe('unknown');
});
