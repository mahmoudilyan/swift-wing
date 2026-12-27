import { expect, test } from 'vitest';
import { z } from 'zod';
import { parseEnvironment } from './parse-environment.ts';

const schema = z.object({ PORT: z.coerce.number().int().default(3001) });

test('converts and defaults values', () => {
  expect(parseEnvironment(schema, { PORT: '8080' })).toEqual({ PORT: 8080 });
  expect(parseEnvironment(schema, {})).toEqual({ PORT: 3001 });
});

test('names the variable that is invalid', () => {
  expect(() => parseEnvironment(schema, { PORT: 'abc' })).toThrow(/PORT/);
});
