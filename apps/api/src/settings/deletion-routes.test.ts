import { startWorkspacePurge } from '@swift-wing/database';
import { deletionPreviewSchema } from '@swift-wing/shared';
import { beforeEach, expect, test } from 'vitest';
import { startBillingServer } from '../../tests/billing-server.ts';

const { ask, clock, database, fake } = await startBillingServer();
const confirm = { name: ' Kestrel Robotics ' };

beforeEach(() => {
  fake.recover();
  clock.at = new Date('2026-12-26T12:00:00Z');
});

async function startGrowth(organizationId: string) {
  const answer = await ask({ organizationId }, 'POST', '/billing/plan', {
    planKey: 'growth',
    prorationDate: null,
    amountDue: 0,
  });
  const { url } = answer.json<{ url: string }>();
  const id = url.split('/').at(-1) ?? '';
  fake.completeCheckout(id);
  await ask({ organizationId }, 'GET', `/billing?checkout=${id}`);
  return () => {
    const found = [...fake.store.subscriptions.values()].at(-1);
    return found?.cancel_at_period_end;
  };
}

test('says what goes, deletes only with the exact name, and closes every route', async () => {
  const admin = { organizationId: 'org_deleted' };
  const isEnding = await startGrowth(admin.organizationId);
  await ask(admin, 'POST', '/sheets', { name: 'Leads', columns: [{ name: 'Email' }] });
  const preview = await ask(admin, 'GET', '/workspace/deletion-preview');
  expect(deletionPreviewSchema.parse(preview.json())).toMatchObject({
    name: 'Kestrel Robotics',
    workflowCount: 0,
    audienceCount: 0,
    restorableUntil: '2027-01-25',
    planName: 'Growth',
    planEndsOn: '2026-12-31',
    boughtLeft: 0,
  });

  const wrong = await ask(admin, 'POST', '/workspace/delete', { name: 'kestrel robotics' });
  expect(wrong.statusCode).toBe(400);
  expect(wrong.json()).toEqual({ error: 'The name does not match.', code: 'name_mismatch' });
  expect((await ask(admin, 'GET', '/workspace/deletion')).statusCode).toBe(404);

  expect((await ask(admin, 'POST', '/workspace/delete', confirm)).statusCode).toBe(204);
  expect(isEnding()).toBe(true);
  for (const url of ['/workspace', '/sheets', '/billing', '/workspace/settings']) {
    const response = await ask(admin, 'GET', url);
    expect(response.statusCode).toBe(410);
    expect(response.json()).toEqual({
      error: 'This workspace was deleted.',
      code: 'workspace_deleted',
    });
  }
  const member = { ...admin, role: 'member' } as const;
  expect((await ask(member, 'GET', '/workspace/deletion')).json()).toEqual({
    name: 'Kestrel Robotics',
    deletedAt: '2026-12-26T12:00:00.000Z',
    purgesOn: '2027-01-25',
    isAdmin: false,
  });

  clock.at = new Date('2027-01-24T12:00:00Z');
  expect((await ask(admin, 'POST', '/workspace/restore')).statusCode).toBe(204);
  expect((await ask(admin, 'POST', '/workspace/restore')).statusCode).toBe(204);
  expect((await ask(admin, 'GET', '/workspace')).statusCode).toBe(200);
  expect(isEnding()).toBe(false);
});

test('deletes nothing when the plan could not be ended', async () => {
  const admin = { organizationId: 'org_billed' };
  await startGrowth(admin.organizationId);
  fake.fail(/./, 'down');

  const response = await ask(admin, 'POST', '/workspace/delete', confirm);

  expect(response.statusCode).toBe(502);
  expect(response.json()).toEqual({
    error: 'We could not end your plan, so nothing was deleted. Try again.',
    code: 'billing_unreachable',
  });
  expect((await ask(admin, 'GET', '/workspace')).statusCode).toBe(200);
});

test('cannot be restored once it is being removed', async () => {
  const admin = { organizationId: 'org_gone' };
  const { id: workspaceId } = (await ask(admin, 'GET', '/workspace')).json<{ id: string }>();
  await ask(admin, 'POST', '/workspace/delete', confirm);
  clock.at = new Date('2027-01-26T12:00:00Z');
  await startWorkspacePurge(database, {
    workspaceId,
    at: clock.at,
    deletedBefore: new Date('2026-12-27T12:00:00Z'),
  });

  const response = await ask(admin, 'POST', '/workspace/restore');

  expect(response.statusCode).toBe(410);
  expect(response.json()).toMatchObject({ code: 'workspace_gone' });
});
