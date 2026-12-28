import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from 'vitest';

function start(environment: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [join(import.meta.dirname, 'check-settings.ts')], {
    encoding: 'utf8',
    env: environment,
  });
}

test('does not start without the secret key of Clerk', () => {
  const { status, stderr } = start({});

  expect(status).toBe(1);
  expect(stderr).toContain('at CLERK_SECRET_KEY');
});

test('starts with the secret key of Clerk', () => {
  expect(start({ CLERK_SECRET_KEY: 'sk_test_example' })).toMatchObject({ status: 0, stderr: '' });
});
