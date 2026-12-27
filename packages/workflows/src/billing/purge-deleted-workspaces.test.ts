import {
  createBillingAccount,
  createSheet,
  deleteWorkspace,
  findWorkspaceState,
  restoreWorkspace,
} from '@swift-wing/database';
import { beforeEach, expect, test, vi } from 'vitest';
import { openBillingWorker } from '../../tests/billing-worker.ts';
import type { WorkspaceCleaner } from '../areas/workspace-cleaners.ts';

const clean = vi.fn<WorkspaceCleaner>(() => Promise.resolve());
const { clock, createWorkspace, database, directory, everything, fake, log, open } =
  await openBillingWorker({ cleaners: [clean] });
const deletedAt = new Date('2026-12-26T12:00:00Z');

beforeEach(async () => {
  await database.execute('delete from workspaces');
  directory.deleteOrganization.mockClear();
  clean.mockClear();
  clock.at = new Date('2027-01-26T12:00:00Z');
});

async function createDeleted(organizationId: string) {
  const workspaceId = await createWorkspace(organizationId);
  await createSheet(database, { workspaceId, name: 'Leads' });
  await deleteWorkspace(database, { workspaceId, at: deletedAt });
  return workspaceId;
}

test('removes a workspace after 30 days, its organization before its record', async () => {
  const workspaceId = await createDeleted('org_old');
  const kept = await createWorkspace('org_kept');
  directory.deleteOrganization.mockImplementationOnce(async (organizationId) => {
    expect(await findWorkspaceState(database, organizationId)).toBeDefined();
  });
  const { run } = open(everything);

  clock.at = new Date('2027-01-25T11:00:00Z');
  await run('purgeDeletedWorkspaces');
  expect(await findWorkspaceState(database, 'org_old')).toBeDefined();
  clock.at = new Date('2027-01-25T13:00:00Z');
  await run('purgeDeletedWorkspaces');

  expect(await findWorkspaceState(database, 'org_old')).toBeUndefined();
  expect(await findWorkspaceState(database, 'org_kept')).toMatchObject({ id: kept });
  expect(directory.deleteOrganization.mock.calls).toEqual([['org_old']]);
  expect(clean.mock.calls.map(([, id]) => id)).toEqual([workspaceId]);
});

test('goes on where it stopped, and the others do not wait for it', async () => {
  const broken = await createDeleted('org_broken');
  await createDeleted('org_fine');
  directory.deleteOrganization.mockImplementation((organizationId) =>
    organizationId === 'org_broken'
      ? Promise.reject(new Error('Clerk is down'))
      : Promise.resolve(),
  );
  const { run } = open(everything);

  await expect(run('purgeDeletedWorkspaces')).rejects.toThrow('not removed: 1');
  expect(await findWorkspaceState(database, 'org_fine')).toBeUndefined();
  expect(await restoreWorkspace(database, broken)).toBe('gone');

  directory.deleteOrganization.mockResolvedValue();
  await run('purgeDeletedWorkspaces');
  expect(await findWorkspaceState(database, 'org_broken')).toBeUndefined();
});

test('ends a plan that still runs, and never forgets one without the Stripe settings', async () => {
  const workspaceId = await createDeleted('org_paying');
  const customer = 'cus_paying';
  fake.store.customers.set(customer, {
    id: customer,
    object: 'customer',
    created: 0,
    email: null,
    invoice_settings: { default_payment_method: null },
    metadata: {},
    name: null,
  });
  await createBillingAccount(database, { workspaceId, stripeCustomerId: customer });
  const withoutStripe = open({ CLERK_SECRET_KEY: everything.CLERK_SECRET_KEY });
  await expect(withoutStripe.run('purgeDeletedWorkspaces')).rejects.toThrow('not removed: 1');
  expect(JSON.stringify(log.mock.calls)).toContain('needs the Stripe settings');

  await open(everything).run('purgeDeletedWorkspaces');
  expect(await findWorkspaceState(database, 'org_paying')).toBeUndefined();
});
