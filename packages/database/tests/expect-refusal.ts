import { expect } from 'vitest';

export async function expectRefusal(query: Promise<unknown>, constraint: string) {
  const error = await query.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toMatchObject({ cause: { constraint } });
}
