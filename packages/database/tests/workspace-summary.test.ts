import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { ensureWorkspace, findWorkspaceSummary } from '../src/index.ts';
import type { RunStatus } from '../src/index.ts';
import { runs } from '../src/schema/index.ts';
import { createFilledWorkspace } from './filled-workspace.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const at = new Date('2026-12-15T00:00:00Z');

test('describes the name, the money of the month and the active runs', async () => {
  const { workspaceId } = await createFilledWorkspace(database);

  await expect(findWorkspaceSummary(database, { workspaceId, at })).resolves.toEqual({
    name: 'Workspace',
    hasActiveRun: false,
    reservedMicros: 0,
    spentMicros: 7000,
    allowanceMicros: null,
    freeMicros: null,
    monthlyMicros: null,
    boughtMicros: 0,
    searchSpentMicros: 0,
    companySpentMicros: 0,
    signalSpentMicros: 0,
  });
});

test.each<[RunStatus, boolean]>([
  ['starting', true],
  ['running', true],
  ['stopping', true],
  ['ending', true],
  ['stopped', false],
  ['ended', false],
])('a run that is %s counts as active: %s', async (status, hasActiveRun) => {
  const { workspaceId, runId } = await createFilledWorkspace(database);
  const other = await createFilledWorkspace(database);
  await database.update(runs).set({ status }).where(eq(runs.id, runId));

  await expect(findWorkspaceSummary(database, { workspaceId, at })).resolves.toMatchObject({
    hasActiveRun,
  });
  await expect(
    findWorkspaceSummary(database, { workspaceId: other.workspaceId, at }),
  ).resolves.toMatchObject({ hasActiveRun: false });
});

test('has nothing to say about a workspace that does not exist', async () => {
  await expect(
    findWorkspaceSummary(database, { workspaceId: randomUUID(), at }),
  ).resolves.toBeUndefined();
});

test('asks for the name only when the workspace is new', async () => {
  const findName = vi.fn(() => Promise.resolve('Kestrel Robotics'));
  const workspace = {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: null,
    findName,
  };
  const workspaceId = await ensureWorkspace(database, workspace);

  await expect(ensureWorkspace(database, workspace)).resolves.toBe(workspaceId);
  await expect(findWorkspaceSummary(database, { workspaceId, at })).resolves.toMatchObject({
    name: 'Kestrel Robotics',
  });
  expect(findName).toHaveBeenCalledTimes(1);
});

test('stores nothing when the name cannot be read', async () => {
  const workspace = { clerkOrganizationId: `org_${randomUUID()}`, monthlyAllowanceMicros: null };

  await expect(
    ensureWorkspace(database, {
      ...workspace,
      findName: () => Promise.reject(new Error('Clerk is down')),
    }),
  ).rejects.toThrow('Clerk is down');
  const workspaceId = await ensureWorkspace(database, {
    ...workspace,
    findName: () => Promise.resolve('Halden Freight'),
  });
  await expect(findWorkspaceSummary(database, { workspaceId, at })).resolves.toMatchObject({
    name: 'Halden Freight',
  });
});
