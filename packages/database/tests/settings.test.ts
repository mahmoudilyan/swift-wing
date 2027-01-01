import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import {
  ensureWorkspace,
  findCredits,
  findSettings,
  saveSettings,
  setMonthlyAllowance,
} from '../src/index.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const at = new Date('2026-12-15T12:00:00Z');

function createWorkspace(monthlyAllowanceMicros: number | null = null) {
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros,
  });
}

test('starts with the defaults, and saves limits and one person’s emails', async () => {
  const workspaceId = await createWorkspace();
  const ada = { workspaceId, clerkUserId: 'user_ada' };
  const grace = { workspaceId, clerkUserId: 'user_grace' };
  const defaults = {
    name: 'Workspace',
    runLimitMicros: 500_000,
    leadLimitMicros: 100_000,
    emails: {
      runFinished: false,
      runPaused: true,
      failure: true,
      lowCredits: true,
      firstVisit: true,
    },
  };
  expect(await findSettings(database, ada)).toEqual(defaults);

  const workspace = { name: 'Kestrel Robotics', runLimitMicros: 300_000, leadLimitMicros: null };
  const emails = {
    runFinished: true,
    runPaused: false,
    failure: true,
    lowCredits: false,
    firstVisit: false,
  };
  await saveSettings(database, { ...ada, workspace, emails });

  expect(await findSettings(database, ada)).toEqual({ ...workspace, emails });
  expect(await findSettings(database, grace)).toEqual({ ...workspace, emails: defaults.emails });
  await saveSettings(database, { ...ada, emails: defaults.emails });
  expect(await findSettings(database, ada)).toEqual({ ...workspace, emails: defaults.emails });
});

test('changes the allowance of one workspace, or of all with the old amount, this month too', async () => {
  const old = 7_000_001;
  const first = await createWorkspace(old);
  const second = await createWorkspace(old);
  const other = await createWorkspace(3_000_000);
  const read = async (workspaceId: string) =>
    (await findCredits(database, { workspaceId, month: '2026-12-01' }))?.allowanceMicros;

  const changed = await setMonthlyAllowance(database, {
    currentMicros: old,
    micros: 1_000_000,
    at,
  });
  expect(changed.toSorted()).toEqual([first, second].toSorted());
  expect(await Promise.all([first, second, other].map(read))).toEqual([
    1_000_000, 1_000_000, 3_000_000,
  ]);

  expect(await setMonthlyAllowance(database, { workspaceId: other, micros: null, at })).toEqual([
    other,
  ]);
  expect(await read(other)).toBeNull();
});
