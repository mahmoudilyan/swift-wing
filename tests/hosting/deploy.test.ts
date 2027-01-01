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
  command?: string;
  failures?: string[];
  running?: string;
  script?: string;
  signal?: { name: string; when: string };
  unhealthy?: string[];
  version?: string;
};

const fakeDocker = `#!/usr/bin/env bash
call="\${SWIFTWING_VERSION:-} $*"
echo "$call" >>"$CALLS"
if [ -n "$SIGNAL_WHEN" ] && [[ $call == *$SIGNAL_WHEN* ]]; then
  node --eval "$STEP_THAT_HEARS_SIGNALS" || exit 1
  echo "$call was not cut off" >>"$CALLS"
fi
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

const stepThatHearsSignals = `
const { readFileSync } = require('node:fs');
for (const name of ['SIGINT', 'SIGTERM']) process.on(name, () => process.exit(1));
process.kill(-readFileSync(process.env.DEPLOY_PID, 'utf8'), 'SIG' + process.env.SIGNAL);
setTimeout(() => {}, 500);
`;

const fakeClock = `#!/usr/bin/env bash
now=$(($(<"$CLOCK") + 10))
echo "$now" | tee "$CLOCK"
`;

const inTerminal = `
set -m
bash -c 'echo $$ >"$DEPLOY_PID" && exec "$0" "$@"' "./$0" "$@" 2>&1 &
wait $!`;
const withoutTerminal = 'set -o pipefail; "./$0" "$@" 2>&1 | true';

function prepareFolder(version: string | undefined) {
  const folder = mkdtempSync(join(tmpdir(), 'deploy-'));
  onTestFinished(() => {
    rmSync(folder, { recursive: true });
  });
  cpSync(deployFolder, join(folder, 'deploy'), {
    recursive: true,
    filter: (path) => !/\.(version|deploying|env|log)$/.test(path),
  });
  mkdirSync(join(folder, 'bin'));
  writeFileSync(join(folder, 'bin/docker'), fakeDocker, { mode: 0o755 });
  writeFileSync(join(folder, 'bin/sleep'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(join(folder, 'bin/date'), fakeClock, { mode: 0o755 });
  writeFileSync(join(folder, 'clock'), '0');
  writeFileSync(join(folder, 'calls'), '');
  if (version !== undefined) {
    writeFileSync(join(folder, 'deploy/.version'), `${version}\n`);
  }
  return folder;
}

function readText(path: string) {
  return existsSync(path) ? readFileSync(path, 'utf8').trim() : null;
}

function run(args: string[], server: Server = {}) {
  const { command = inTerminal, failures = [], script = 'deploy.sh', unhealthy = [] } = server;
  const folder = prepareFolder(server.version);
  const { status, stdout } = spawnSync('bash', ['-c', command, script, ...args], {
    cwd: join(folder, 'deploy'),
    encoding: 'utf8',
    env: {
      PATH: `${join(folder, 'bin')}:${process.env['PATH'] ?? ''}`,
      CALLS: join(folder, 'calls'),
      CLOCK: join(folder, 'clock'),
      DEPLOY_PID: join(folder, 'pid'),
      FAILURES: failures.join('\n'),
      RUNNING: server.running,
      SIGNAL: server.signal?.name,
      SIGNAL_WHEN: server.signal?.when,
      STEP_THAT_HEARS_SIGNALS: stepThatHearsSignals,
      UNHEALTHY: unhealthy.join(' '),
    },
  });
  return {
    calls: readFileSync(join(folder, 'calls'), 'utf8').trim().split('\n'),
    isLocked: existsSync(join(folder, 'deploy/.deploying')),
    log: readText(join(folder, 'deploy/deploy.log')),
    output: stdout,
    status,
    version: readText(join(folder, 'deploy/.version')),
  };
}

const start = (version: string, service: string) =>
  `${version} compose up --detach --no-build --no-deps ${service}`;
const startAll = (version: string) =>
  ['backup', 'worker', 'api', 'web'].map((service) => start(version, service));
const goBack = (version: string) =>
  ['api', 'web', 'worker', 'backup'].map((service) => start(version, service));

function findStarts(calls: readonly string[]) {
  return calls.filter((call) => / up .* (?:backup|worker|api|web)$/.test(call));
}

test('migrates before the new version starts, and remembers it', () => {
  const { calls, isLocked, status, version } = run(['next'], { version: 'current' });
  const migration = calls.indexOf('next compose run --rm migrate');

  expect(status).toBe(0);
  expect(migration).toBeGreaterThan(0);
  expect(calls.indexOf(start('next', 'backup'))).toBeGreaterThan(migration);
  expect(findStarts(calls)).toEqual(startAll('next'));
  expect(version).toBe('next');
  expect(isLocked).toBe(false);
});

test('keeps the old version up when the migration fails', () => {
  const failures = ['run --rm migrate'];
  const { calls, isLocked, status, output, version } = run(['next'], {
    failures,
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([]);
  expect(output).toContain('Running version: current');
  expect(version).toBe('current');
  expect(isLocked).toBe(false);
});

test('goes back to the version before when the new one is not healthy', () => {
  const { calls, status, output, version } = run(['next'], {
    unhealthy: ['next'],
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([...startAll('next'), ...goBack('current')]);
  expect(output).toContain('Version current runs again');
  expect(version).toBe('current');
});

test('goes back when the new version cannot be started at all', () => {
  const { calls, status, version } = run(['next'], {
    failures: [start('next', 'worker')],
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([
    start('next', 'backup'),
    start('next', 'worker'),
    ...goBack('current'),
  ]);
  expect(version).toBe('current');
});

test('gives a version 2 minutes to get healthy', () => {
  const { calls } = run(['next'], { unhealthy: ['next'] });
  const looks = calls.filter(
    (call) => call.includes('ps --all') && call.endsWith(' backup worker api web'),
  );

  expect(looks).toHaveLength(11);
});

test('says so when the version before is not healthy either, or when there is none', () => {
  const both = run(['next'], { unhealthy: ['next', 'current'], version: 'current' });
  const first = run(['next'], { unhealthy: ['next'] });

  expect(both.status).toBe(1);
  expect(both.output).toContain('Version current is not healthy either');
  expect(first.status).toBe(1);
  expect(first.output).toContain('there is no other version to go back to');
  expect(findStarts(first.calls)).toEqual(startAll('next'));
  expect(first.version).toBeNull();
});

test.each(['INT', 'TERM'])('goes back when %s ends the deploy while it waits', (name) => {
  const { calls, isLocked, output, status, version } = run(['next'], {
    signal: { name, when: 'next compose ps --all --format {{.Health}} *web' },
    unhealthy: ['next'],
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([...startAll('next'), ...goBack('current')]);
  expect(output).toContain('Version next was stopped before it was healthy');
  expect(output).toContain('Version current runs again');
  expect(version).toBe('current');
  expect(isLocked).toBe(false);
});

test('goes back when it is ended in the middle of replacing the services', () => {
  const { calls, status, version } = run(['next'], {
    signal: { name: 'INT', when: start('next', 'worker') },
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([
    start('next', 'backup'),
    start('next', 'worker'),
    ...goBack('current'),
  ]);
  expect(calls).toContain(`${start('next', 'worker')} was not cut off`);
  expect(version).toBe('current');
});

test('goes back to the end when it is ended again on the way', () => {
  const { calls, output, status } = run(['next'], {
    signal: { name: 'INT', when: '{{.Health}} *web' },
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([...startAll('next'), ...goBack('current')]);
  expect(output).toContain('Version current runs again');
});

test('changes nothing when it is ended before the new version starts', () => {
  const { calls, isLocked, status, version } = run(['next'], {
    signal: { name: 'INT', when: 'run --rm migrate' },
    version: 'current',
  });

  expect(status).toBe(130);
  expect(findStarts(calls)).toEqual([]);
  expect(version).toBe('current');
  expect(isLocked).toBe(false);
});

test('goes on when the terminal is closed, and keeps what it said', () => {
  const { calls, log, status, version } = run(['next'], {
    signal: { name: 'HUP', when: 'next compose ps --all --format {{.Health}} *web' },
    version: 'current',
  });

  expect(status).toBe(0);
  expect(findStarts(calls)).toEqual(startAll('next'));
  expect(log).toContain('Version next runs');
  expect(version).toBe('next');
});

test('goes back also when nobody can read what it says', () => {
  const { calls, log, status, version } = run(['next'], {
    command: withoutTerminal,
    unhealthy: ['next'],
    version: 'current',
  });

  expect(status).toBe(1);
  expect(findStarts(calls)).toEqual([...startAll('next'), ...goBack('current')]);
  expect(log).toContain('Version current runs again');
  expect(version).toBe('current');
});

test('waits for a running backup before it touches the databases', () => {
  const wait = 'next compose exec -T backup flock --timeout 600 /tmp/databases.lock true';
  const update = run(['next'], { failures: [wait], version: 'current' });
  const first = run(['next']);

  expect(update.status).toBe(0);
  expect(update.calls.indexOf(wait)).toBeGreaterThan(0);
  expect(update.calls.indexOf(start('next', 'postgres'))).toBeGreaterThan(
    update.calls.indexOf(wait),
  );
  expect(first.calls).not.toContain(wait);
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
  const { calls, status, output } = run(['latest', 'next'], { running, script: 'restore.sh' });

  expect(status).toBe(1);
  expect(output).toContain('Restore only on an empty server');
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
