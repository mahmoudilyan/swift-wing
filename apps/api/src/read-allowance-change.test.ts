import { expect, test } from 'vitest';
import { readAllowanceChange } from './read-allowance-change.ts';

const workspaceId = '0193b4c0-0000-7000-8000-000000000001';

test('reads one workspace or all with the same allowance', () => {
  expect(readAllowanceChange(['--', '--workspace', workspaceId, '--to', '5000'])).toEqual({
    workspaceId,
    micros: 50_000_000,
  });
  expect(readAllowanceChange(['--workspace', workspaceId, '--to', 'unlimited'])).toEqual({
    workspaceId,
    micros: null,
  });
  expect(readAllowanceChange(['--every-workspace-with', '10000', '--to', '1000'])).toEqual({
    currentMicros: 100_000_000,
    micros: 10_000_000,
  });
});

test.each([
  ['nothing', []],
  ['no choice of workspaces', ['--to', '1000']],
  ['no amount', ['--workspace', workspaceId]],
  ['both choices', ['--workspace', workspaceId, '--every-workspace-with', '1', '--to', '2']],
  ['a separator', ['--workspace', workspaceId, '--to', '1,000']],
  ['a negative amount', ['--workspace', workspaceId, '--to=-1']],
  ['an unknown option', ['--all', '--to', '1000']],
])('refuses %s', (_name, args) => {
  expect(() => readAllowanceChange(args)).toThrow();
});
