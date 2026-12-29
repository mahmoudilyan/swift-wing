import { expect, test } from 'vitest';
import { environmentSchema } from './environment.ts';

const required = {
  CLERK_PUBLISHABLE_KEY: 'pk_test_example',
  CLERK_SECRET_KEY: 'sk_test_example',
  DATABASE_URL: 'postgres://swiftwing:swiftwing@127.0.0.1:5433/swiftwing',
};

test('uses local defaults', () => {
  expect(environmentSchema.parse(required)).toEqual({
    ...required,
    HOST: '127.0.0.1',
    PORT: 3001,
    STORE_PACE_SECONDS: 2,
    TEMPORAL_ADDRESS: '127.0.0.1:7233',
    TEMPORAL_NAMESPACE: 'default',
  });
});

test.each(['', '0', '65536', 'abc'])('rejects the port %j', (PORT) => {
  expect(environmentSchema.safeParse({ ...required, PORT }).success).toBe(false);
});

test.each(['CLERK_PUBLISHABLE_KEY', 'CLERK_SECRET_KEY', 'DATABASE_URL'])('requires %s', (name) => {
  expect(environmentSchema.safeParse({ ...required, [name]: '' }).success).toBe(false);
});

test('reads the monthly allowance as whole micro-dollars', () => {
  const read = (DEFAULT_MONTHLY_ALLOWANCE_MICROS: string) =>
    environmentSchema.safeParse({ ...required, DEFAULT_MONTHLY_ALLOWANCE_MICROS });

  expect(read('10000000').data?.DEFAULT_MONTHLY_ALLOWANCE_MICROS).toBe(10_000_000);
  expect(read('').success).toBe(false);
  expect(read('-1').success).toBe(false);
  expect(read('1.5').success).toBe(false);
});
