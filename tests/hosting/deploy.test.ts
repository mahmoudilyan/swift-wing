import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { deployFolder } from './read-compose.ts';

type Server = {
  failures?: string[];
  running?: string;
  script?: string;
  unhealthy?: string[];
  version?: string;
};

const fakeDocker = `#!/usr/bin/env bash
call="\${SWIFTWING_VERSION:-} $*"
echo "$call" >>"$CALLS"
case "$call" in
  *"config --images"*) echo "swiftwing/web:$SWIFTWING_VERSION" ;;
  *" images "*) printf '%s\\n' old current next ;;
  *"ps --services"*) printf "$RUNNING" ;;
  *"ps --all --format {{.Health}} "*)
    for service in "\${@:6}"; do
      [[ " $UNHEALTHY " == *" $SWIFTWING_VERSION "* && $service = api ]] && echo starting || echo healthy
    done
    ;;
esac
while read -r failure; do
  if [ -n "$failure" ] && [[ $call == *"$failure"* ]]; then
    exit 1
  fi
done <<<"$FAILURES"
`;

const fakeClock = `#!/usr/bin/env bash
now=$(($(<"$CLOCK") + 10))
echo "$now" | tee "$CLOCK"
`;

function run(
  args: string[],
  { failures = [], running = '', script = 'deploy.sh', unhealthy = [], version }: Server = {},
) {
  const folder = mkdtempSync(join(tmpdir(), 'deploy-'));
  onTestFinished(() => {
    rmSync(folder, { recursive: true });
  });
  const calls = join(folder, 'calls');
  const versionFile = join(folder, 'deploy/.version');
  cpSync(deployFolder, join(folder, 'deploy'), {
    recursive: true,
    filter: (path) => !/\.(version|deploying|env)$/.test(path),
  });
  mkdirSync(join(folder, 'bin'));
  writeFileSync(join(folder, 'bin/docker'), fakeDocker, { mode: 0o755 });
  writeFileSync(join(folder, 'bin/sleep'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(join(folder, 'bin/date'), fakeClock, { mode: 0o755 });
  writeFileSync(join(folder, 'clock'), '0');
  writeFileSync(calls, '');
  if (version !== undefined) {
    writeFileSync(versionFile, `${version}\n`);
  }
  const { status, stderr } = spawnSync(join(folder, 'deploy', script), args, {
    encoding: 'utf8',
    env: {
      PATH: `${join(folder, 'bin')}:${process.env['PATH'] ?? ''}`,
      CALLS: calls,
      FAILURES: failures.join('\n'),
      CLOCK: join(folder, 'clock'),
      RUNNING: running,
      UNHEALTHY: unhealthy.join(' '),
    },
  });
  return {
    calls: readFileSync(calls, 'utf8').trim().split('\n'),
    isLocked: existsSync(join(folder, 'deploy/.deploying')),
    status,
    stderr,
    version: existsSync(versionFile) ? readFileSync(versionFile, 'utf8').trim() : null,
  };
}

const start = (version: string) =>
  `${version} compose up --detach --no-build --no-deps web api worker backup`;

function findStarts(calls: readonly string[]) {
  return calls.filter((call) => call.includes('web api worker backup') && call.includes(' up '));
}

test('migrates before the new version starts, and remembers it', () => {
  const { calls, isLocked, status, version } = run(['next'], { version: 'current' });
  const migration = calls.indexOf('next compose run --rm migrate');

  expect(status).toBe(0);
  expect(migration).toBeGreaterThan(0);
  expect(calls.indexOf(start('next'))).toBeGreaterThan(migration);
  expect(findStarts(calls)).toEqual([start('next')]);
  expect(version).toBe('next');
  expect(isLocked).toBe(false);
});

test('keeps the old version up when the migration fails', () => {
  const failures = ['run --rm migrate'];
  const { calls, isLocked, status, stderr, version } = run(['next'], {
    failures,
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([]);
  expect(stderr).toContain('Running version: current');
  expect(version).toBe('current');
  expect(isLocked).toBe(false);
});

test('goes back to the version before when the new one is not healthy', () => {
  const { calls, status, stderr, version } = run(['next'], {
    unhealthy: ['next'],
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([start('next'), start('current')]);
  expect(stderr).toContain('Version current runs again');
  expect(version).toBe('current');
});

test('goes back when the new version cannot be started at all', () => {
  const { calls, status, version } = run(['next'], {
    failures: [start('next')],
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([start('next'), start('current')]);
  expect(version).toBe('current');
});

test('gives a version 2 minutes to get healthy', () => {
  const { calls } = run(['next'], { unhealthy: ['next'] });
  const looks = calls.filter((call) => call.includes('ps --all') && call.includes('web api'));

  expect(looks).toHaveLength(11);
});

test('says so when the version before is not healthy either, or when there is none', () => {
  const both = run(['next'], { unhealthy: ['next', 'current'], version: 'current' });
  const first = run(['next'], { unhealthy: ['next'] });

  expect(both.status).toBe(1);
  expect(both.stderr).toContain('Version current is not healthy either');
  expect(first.status).toBe(1);
  expect(first.stderr).toContain('there is no other version to go back to');
  expect(first.version).toBeNull();
});

test('keeps the images of the last two versions and removes older ones', () => {
  const { calls } = run(['next'], { version: 'current' });

  expect(calls.filter((call) => call.includes(' rmi '))).toEqual([' rmi swiftwing/web:old']);
});

test('keeps the version to go back to when the same version starts again', () => {
  const { calls, status } = run(['current'], { version: 'current' });

  expect(status).toBe(0);
  expect(calls.some((call) => call.includes(' rmi '))).toBe(false);
});

test('restores only where nothing runs', () => {
  const running = 'postgres\\nworker\\n';
  const { calls, status, stderr } = run(['latest', 'next'], { running, script: 'restore.sh' });

  expect(status).toBe(1);
  expect(stderr).toContain('Restore only on an empty server');
  expect(calls.some((call) => call.includes('backup restore'))).toBe(false);
});

test('restores before anything can write, then starts the version', () => {
  const { calls, status, version } = run(['1a2b3c4d', 'next'], { script: 'restore.sh' });
  const restored = calls.indexOf('next compose run --rm --no-deps backup restore 1a2b3c4d');

  expect(status).toBe(0);
  expect(restored).toBeGreaterThan(0);
  expect(calls.slice(0, restored).filter((call) => call.includes(' up '))).toEqual([
    'next compose up --detach --wait --wait-timeout 180 postgres',
  ]);
  expect(calls.indexOf('next compose run --rm migrate')).toBeGreaterThan(restored);
  expect(version).toBe('next');
});
