import { expect, test } from 'vitest';
import { signInPath } from './sign-in-path.server.ts';

test('the ID in the address of a page never leads to another route of the API', () => {
  const path = signInPath('../../billing/plan/keep?', 'cancel');

  expect(new URL(path, 'http://api.example').pathname).toMatch(
    /^\/connections\/sign-ins\/[^/]+\/cancel$/,
  );
});
