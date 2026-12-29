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
  cat >>/fakes/email
fi
if [ -n "$HANGS" ] && [[ $call == *"$HANGS"* ]]; then
  sleep 8
fi
if [ -n "$FAILS" ] && [[ $call == *"$FAILS"* ]]; then
  exit "$CODE"
fi
if [ "$(basename "$0")" = psql ]; then
  echo 0
fi
`;

const fakeDate = `#!/usr/bin/env bash
[ "$*" = +%s ] && echo 3599 || exec /bin/date "$@"
`;

const backUp = 'back-up; code=$?; ls /tmp >&2; exit $code';

function countEmails(email: string) {
  return email.split('Subject: Swiftwing backup failed').length - 1;
}

function run(command: string, { code = 1, fails = '', hangs = '' } = {}) {
  const fakes = mkdtempSync(join(tmpdir(), 'backup-'));
  onTestFinished(() => {
    rmSync(fakes, { recursive: true });
  });
  for (const name of ['curl', 'pg_dump', 'pg_restore', 'psql', 'restic', 'vacuumdb']) {
    writeFileSync(join(fakes, name), fakeTool, { mode: 0o755 });
  }
  writeFileSync(join(fakes, 'date'), fakeDate, { mode: 0o755 });
  writeFileSync(join(fakes, 'calls'), '', { mode: 0o666 });
  writeFileSync(join(fakes, 'email'), '', { mode: 0o666 });
  const settings = {
    CODE: String(code),
    DOMAIN: 'swiftwing.example',
    EMAIL_FROM: 'Swiftwing <hello@swiftwing.example>',
    FAILS: fails,
    HANGS: hangs,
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
      `mkdir /scripts && for file in /backup/*.sh; do install "$file" "/scripts/$(basename "$file" .sh)"; done; ${command}`,
    ],
    { encoding: 'utf8' },
  );
  const read = (name: string) => readFileSync(join(fakes, name), 'utf8');
  return { calls: read('calls').trim().split('\n'), email: read('email'), status, stderr };
}

test('reads all databases, Temporal first, stores them and keeps 24 hours and 30 days', () => {
  const { calls, email, status, stderr } = run(backUp);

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
  const { calls, status } = run(backUp, { code: 10, fails: 'restic cat config' });

  expect(status).toBe(0);
  expect(calls).toContain('restic init');
});

test.each([
  ['pg_dump', 'Reading the databases'],
  ['restic cat config', 'Opening the backup storage'],
  ['restic backup', 'Storing the backup'],
  ['restic forget', 'Removing old backups'],
])('sends an email when %s fails, and leaves no copy behind', (fails, step) => {
  const { calls, email, status, stderr } = run(backUp, { fails });

  expect(status).toBe(1);
  expect(email).toContain('To: owner@swiftwing.example');
  expect(email).toContain(`Step: ${step}`);
  expect(calls).not.toContain('restic init');
  expect(calls.join('') + email + stderr).not.toContain('private-password');
  expect(stderr.split('\n')).not.toContain('databases');
});

test.each(['TERM', 'INT', 'HUP'])('sends an email when a backup is cut off by %s', (signal) => {
  const { email, status, stderr } = run(`timeout --signal=${signal} 2 ${backUp}`, {
    hangs: 'restic backup',
  });

  expect(status).toBe(124);
  expect(countEmails(email)).toBe(1);
  expect(email).toContain('Step: Storing the backup');
  expect(stderr).toContain('The backup failed. Step: Storing the backup');
  expect(stderr.split('\n')).not.toContain('databases');
});

test('leaves the files of a running backup alone when a second one gives up', () => {
  const { email, status } = run(
    'back-up & sleep 1; timeout 1 back-up; ls -d /tmp/databases && wait %1',
    { hangs: '/temporal.dump' },
  );

  expect(email).toContain('Step: Waiting for another backup to end');
  expect(status).toBe(0);
});

test('reports a backup that is cut off because its container stops', () => {
  const { calls, email, status } = run('run-hourly & sleep 3; kill -TERM $!; wait $!', {
    hangs: 'restic backup',
  });

  expect(status).toBe(0);
  expect(calls.filter((call) => call.startsWith('restic backup'))).toHaveLength(1);
  expect(countEmails(email)).toBe(1);
  expect(email).toContain('Step: Storing the backup');
});

test('stops at once when no backup runs', () => {
  const { calls, email, status } = run(
    'rm /fakes/date; run-hourly & sleep 1; kill -TERM $!; wait $!',
  );

  expect(status).toBe(0);
  expect(calls).toEqual(['']);
  expect(email).toBe('');
});

test('reports a backup that had to be killed, and goes on with the next one', () => {
  const { email } = run(
    `printf '#!/bin/sh\\nkill -KILL $$\\n' >/scripts/back-up; timeout 3 run-hourly`,
  );

  expect(countEmails(email)).toBeGreaterThan(1);
  expect(email).toContain('Step: Ending a backup that was stuck');
});

test('restores without writing to the storage', () => {
  const { calls, status } = run('restore latest');

  expect(status).toBe(0);
  expect(calls.find((call) => call.startsWith('restic'))).toContain(
    'restore latest --no-lock --target',
  );
});
