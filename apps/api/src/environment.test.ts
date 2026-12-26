import { expect, test } from 'vitest';
import { environmentSchema } from './environment.ts';

const keys = { CLERK_PUBLISHABLE_KEY: 'pk_test_example', CLERK_SECRET_KEY: 'sk_test_example' };

test('uses local defaults', () => {
  expect(environmentSchema.parse(keys)).toEqual({
    ...keys,
    HOST: '127.0.0.1',
    PORT: 3001,
  });
});

test.each(['', '0', '65536', 'abc'])('rejects the port %j', (PORT) => {
  expect(environmentSchema.safeParse({ ...keys, PORT }).success).toBe(false);
});

test.each(['CLERK_PUBLISHABLE_KEY', 'CLERK_SECRET_KEY'])('requires %s', (name) => {
  expect(environmentSchema.safeParse({ ...keys, [name]: '' }).success).toBe(false);
});
