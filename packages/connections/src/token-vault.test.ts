import { randomBytes } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { createTokenVault } from './token-vault.ts';

const place = { workspaceId: 'workspace-1', recordId: 'connection-1', column: 'access_token' };
const key = randomBytes(32);

test('opens what it sealed and hides the value', () => {
  const vault = createTokenVault({ key });
  const sealed = vault.seal('secret token é', place);
  expect(sealed).toMatch(/^v1\.[0-9a-f]{8}\.[\w-]{16}\.[\w-]{22}\.[\w-]+$/);
  expect(sealed).not.toContain('secret');
  expect(vault.open(sealed, place)).toBe('secret token é');
  expect(vault.open(vault.seal('', place), place)).toBe('');
});

test('never seals a value the same way twice', () => {
  const vault = createTokenVault({ key });
  expect(new Set(Array.from({ length: 50 }, () => vault.seal('same', place))).size).toBe(50);
});

test.each([
  ['workspace', { workspaceId: 'workspace-2' }],
  ['record', { recordId: 'connection-2' }],
  ['column', { column: 'refresh_token' }],
])('does not open a value copied to another %s', (_name, change) => {
  const vault = createTokenVault({ key });
  expect(vault.open(vault.seal('secret', place), { ...place, ...change })).toBeUndefined();
});

test('does not open a changed or malformed value', () => {
  const vault = createTokenVault({ key });
  const parts = vault.seal('secret', place).split('.');
  for (const index of [2, 3, 4]) {
    const changed = parts.map((part, position) =>
      position === index ? `${part.startsWith('A') ? 'B' : 'A'}${part.slice(1)}` : part,
    );
    expect(vault.open(changed.join('.'), place)).toBeUndefined();
  }
  const shortTag = parts.map((part, position) => (position === 3 ? part.slice(0, 6) : part));
  for (const value of ['', 'secret', 'v2.a.b.c.d', shortTag.join('.'), `${parts.join('.')}.x`]) {
    expect(vault.open(value, place)).toBeUndefined();
  }
});

describe('changing the key', () => {
  const newKey = randomBytes(32);

  test('opens old values while the previous key is kept', () => {
    const sealed = createTokenVault({ key }).seal('secret', place);
    const both = createTokenVault({ key: newKey, previousKey: key });
    expect(both.open(sealed, place)).toBe('secret');
    expect(both.usesCurrentKey(sealed)).toBe(false);

    const rewritten = both.seal('secret', place);
    expect(both.usesCurrentKey(rewritten)).toBe(true);
    const newOnly = createTokenVault({ key: newKey });
    expect(newOnly.open(rewritten, place)).toBe('secret');
    expect(newOnly.open(sealed, place)).toBeUndefined();
  });

  test('refuses a key of another length', () => {
    expect(() => createTokenVault({ key: randomBytes(16) })).toThrow('32 bytes');
    expect(() => createTokenVault({ key, previousKey: randomBytes(31) })).toThrow('32 bytes');
  });
});
