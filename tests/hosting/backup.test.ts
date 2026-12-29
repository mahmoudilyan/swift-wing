import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { deployFolder } from './read-compose.ts';

const fakeTool = `#!/usr/bin/env bash
call="$(basename "$0") $*"
echo "$call" >>/fakes/calls
if [ "$(basename "$0")" = curl ]; then
  cat >/fakes/email
fi
if [ -n "$FAILS" ] && [[ $call == *"$FAILS"* ]]; then
  exit "$CODE"
fi
`;

function backUp({ code = 1, fails = '' }: { code?: number; fails?: string } = {}) {
  const fakes = mkdtempSync(join(tmpdir(), 'backup-'));
  onTestFinished(() => {
    rmSync(fakes, { recursive: true });
  });
  for (const name of ['curl', 'pg_dump', 'restic']) {
    writeFileSync(join(fakes, name), fakeTool, { mode: 0o755 });
  }
  writeFileSync(join(fakes, 'calls'), '', { mode: 0o666 });
  writeFileSync(join(fakes, 'email'), '', { mode: 0o666 });
  const settings = {
    CODE: String(code),
    DOMAIN: 'swiftwing.example',
    EMAIL_FROM: 'Swiftwing <hello@swiftwing.example>',
    FAILS: fails,
    OWNER_EMAIL: 'owner@swiftwing.example',
    PATH: '/fakes:/scripts:/usr/bin:/bin',
    SMTP_URL: 'smtp://user:private-password@mail.example:587',
  };
  const { status, stderr } = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      ...['--volume', `${fakes}:/fakes`, '--volume', `${join(deployFolder, 'backup')}:/backup:ro`],
      ...Object.entries(settings).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
      ...['--entrypoint', '/bin/bash', 'postgres:18', '-c'],
      'mkdir /scripts && cp /backup/report-failure.sh /scripts/report-failure && chmod +x /scripts/* && bash /backup/back-up.sh; code=$?; ls /tmp >&2; exit $code',
    ],
    { encoding: 'utf8' },
  );
  const read = (name: string) => readFileSync(join(fakes, name), 'utf8');
  return { calls: read('calls').trim().split('\n'), email: read('email'), status, stderr };
}

test('reads all databases, Temporal first, stores them and keeps 24 hours and 30 days', () => {
  const { calls, email, status, stderr } = backUp();

  expect(status).toBe(0);
  expect(calls.map((call) => call.split(' ').slice(0, 2).join(' '))).toEqual([
    'pg_dump --format=custom',
    'pg_dump --format=custom',
    'pg_dump --format=custom',
    'restic cat',
    'restic unlock',
    'restic backup',
    'restic forget',
  ]);
  expect(calls.slice(0, 3).map((call) => call.split(' ').at(-1))).toEqual([
    'temporal',
    'temporal_visibility',
    'swiftwing',
  ]);
  expect(calls.at(-1)).toContain('--keep-hourly 24 --keep-daily 30 --prune');
  expect(email).toBe('');
  expect(stderr.split('\n')).not.toContain('databases');
});

test('makes the storage ready the first time', () => {
  const { calls, status } = backUp({ code: 10, fails: 'restic cat config' });

  expect(status).toBe(0);
  expect(calls).toContain('restic init');
});

test.each([
  ['pg_dump', 'Reading the databases'],
  ['restic cat config', 'Opening the backup storage'],
  ['restic backup', 'Storing the backup'],
  ['restic forget', 'Removing old backups'],
])('sends an email when %s fails, and leaves no copy behind', (fails, step) => {
  const { calls, email, status, stderr } = backUp({ fails });

  expect(status).toBe(1);
  expect(email).toContain('To: owner@swiftwing.example');
  expect(email).toContain(`Step: ${step}`);
  expect(calls).not.toContain('restic init');
  expect(calls.join('') + email + stderr).not.toContain('private-password');
  expect(stderr.split('\n')).not.toContain('databases');
});
