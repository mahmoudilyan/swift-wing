import { expect, test } from 'vitest';
import {
  deleteList,
  readListBuild,
  saveToolCompanies,
  startListBuild,
  stopListBuild,
} from '../src/index.ts';
import { createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import {
  describeBuild,
  describePeople,
  readBuildMoney,
  savePage,
  startTestBuild,
} from './people-build.ts';

const database = await openTestDatabase();

async function start(companyLimit: number, peopleCount = 5) {
  const workspaceId = await createWorkspace(database, 2_000_000);
  const started = await startTestBuild(database, { workspaceId, peopleCount, companyLimit });
  return {
    workspaceId,
    ...started,
    readMoney: () => readBuildMoney(database, workspaceId, started.buildId),
  };
}

function save(buildId: string, index: number, domains: string[], isLast = false) {
  return saveToolCompanies(database, { buildId, index, domains, isLast, costMicros: 54_000 });
}

test('holds the price of every company and person, and charges the companies it found', async () => {
  const { buildId, readMoney } = await start(3);
  expect(await readMoney()).toMatchObject({ build: [0, 155_000], month: [0, 155_000] });

  expect(await save(buildId, 0, ['a.example', 'b.example'])).toBe('running');
  expect(await readMoney()).toMatchObject({ build: [100_000, 55_000], month: [100_000, 55_000] });
  expect(await readListBuild(database, buildId)).toMatchObject({
    companyCount: 2,
    companyPages: [['a.example', 'b.example']],
    hasAllCompanies: false,
  });

  await savePage(database, buildId, describePeople(1, 2), { isLast: true, branchCount: 2 });
  expect(await readMoney()).toMatchObject({ addedCount: 2, build: [102_000, 53_000] });
});

test('never charges above the companies asked for, nor twice for the same one', async () => {
  const { buildId, readMoney } = await start(3);
  await save(buildId, 0, ['a.example', 'b.example']);
  await save(buildId, 0, ['a.example', 'b.example']);
  await save(buildId, 1, ['b.example', 'c.example', 'd.example']);
  await save(buildId, 2, ['e.example']);

  expect(await readListBuild(database, buildId)).toMatchObject({
    companyCount: 3,
    companyPages: [['a.example', 'b.example'], ['c.example']],
    hasAllCompanies: true,
  });
  expect(await readMoney()).toMatchObject({ build: [150_000, 5000] });
});

test('gives back what was held when enough people were found early', async () => {
  const { buildId, readMoney } = await start(20, 2);
  await save(buildId, 0, ['a.example']);

  expect(await savePage(database, buildId, describePeople(1, 9), { branchCount: Infinity })).toBe(
    'finished',
  );

  expect(await readMoney()).toEqual({
    status: 'finished',
    addedCount: 2,
    build: [52_000, 0],
    month: [52_000, 0],
  });
});

test('adds no companies to a build that ended, or to a list that is gone', async () => {
  const ended = await start(2);
  await stopListBuild(database, ended.buildId);
  expect(await save(ended.buildId, 0, ['a.example'])).toBe('failed');

  const gone = await start(2);
  await deleteList(database, { workspaceId: gone.workspaceId, sheetId: gone.listId });
  expect(await save(gone.buildId, 0, ['a.example'])).toBe('cancelled');
  expect(await gone.readMoney()).toMatchObject({ build: [0, 0], month: [0, 0] });
});

test('does not start when the companies alone cost more than is left', async () => {
  const workspaceId = await createWorkspace(database, 100_000);
  const build = describeBuild({ workspaceId, peopleCount: 1, companyLimit: 2 });

  expect(await startListBuild(database, build)).toEqual({
    status: 'not_enough_credits',
    leftMicros: 100_000,
  });
  expect(await startListBuild(database, { ...build, companyLimit: 1 })).toMatchObject({
    status: 'started',
  });
});
