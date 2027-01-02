import { afterEach, expect, test, vi } from 'vitest';
import { allowForSharedMachine } from './allow-for-shared-machine.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

test('a limit holds as it is, and is half as long again on the shared machines of GitHub', () => {
  vi.stubEnv('GITHUB_ACTIONS', undefined);
  expect(allowForSharedMachine(2000)).toBe(2000);

  vi.stubEnv('GITHUB_ACTIONS', 'true');
  expect(allowForSharedMachine(2000)).toBe(3000);
});
