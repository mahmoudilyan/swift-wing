import { expect, test } from 'vitest';
import { environmentSchema } from './environment.ts';

test('uses local defaults', () => {
  expect(environmentSchema.parse({})).toEqual({ HOST: '127.0.0.1', PORT: 3001 });
});

test.each(['', '0', '65536', 'abc'])('rejects the port %j', (PORT) => {
  expect(environmentSchema.safeParse({ PORT }).success).toBe(false);
});
