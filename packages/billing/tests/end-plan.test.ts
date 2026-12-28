import { expect, test } from 'vitest';
import {
  endPlanNow,
  endPlanWithWorkspace,
  restorePlanWithWorkspace,
  syncBilling,
  syncStaleBilling,
} from '../src/index.ts';
import { openBilling } from './billing-fixture.ts';

const { clock, context, createWorkspace, deliver, fake } = await openBilling();

test('a deleted workspace is not charged again, and gets its plan back when restored', async () => {
  const workspace = await createWorkspace();
  const { workspaceId } = workspace;
  await endPlanWithWorkspace(context, workspaceId);
  await workspace.startPlan('growth');

  await endPlanWithWorkspace(context, workspaceId);
  expect((await workspace.describe()).current).toMatchObject({ endsOn: '2026-12-31' });
  await restorePlanWithWorkspace(context, workspaceId);
  expect((await workspace.describe()).current).toMatchObject({ endsOn: null });
});

test('restoring does not undo a cancellation from before', async () => {
  const workspace = await createWorkspace();
  const { workspaceId } = workspace;
  await workspace.startPlan('growth');
  fake.cancelInPortal((await workspace.readAccount()).stripeSubscriptionId ?? '');
  await deliver();

  await endPlanWithWorkspace(context, workspaceId);
  await restorePlanWithWorkspace(context, workspaceId);

  expect((await workspace.describe()).current).toMatchObject({ endsOn: '2026-12-31' });
});

test('fails when Stripe cannot be reached, and can end a plan at once, twice', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  const { stripeCustomerId } = await workspace.readAccount();
  fake.fail(/./, 'down');
  await expect(endPlanWithWorkspace(context, workspace.workspaceId)).rejects.toMatchObject({
    code: 'billing_unreachable',
  });
  fake.recover();

  await endPlanNow(context, stripeCustomerId);
  await endPlanNow(context, stripeCustomerId);
  await deliver();
  expect(await workspace.describe()).toMatchObject({ status: 'none', current: null });
});

test('repairs a lost webhook and the name of the customer, and goes on after a failure', async () => {
  const lost = await createWorkspace();
  await lost.startPlan('growth');
  const { stripeCustomerId } = await lost.readAccount();
  await context.database.execute(`update workspaces set name = 'Kestrel Robotics'`);
  clock.at = new Date('2027-01-01T01:30:00Z');
  fake.renewAll();
  fake.store.events.length = 0;

  fake.fail(/customers/, 'down');
  await syncStaleBilling(context, { limit: 1 });
  expect((await lost.describe()).status).toBe('renewing');
  fake.recover();
  clock.at = new Date('2027-01-01T02:31:00Z');
  await syncStaleBilling(context, { limit: 20 });

  expect((await lost.describe()).status).toBe('active');
  expect(fake.store.customers.get(stripeCustomerId)?.name).toBe('Kestrel Robotics');
});

test('ignores customers that belong to something else', async () => {
  await syncBilling(context, 'cus_unknown');

  expect(fake.requests.some(({ path }) => path.includes('cus_unknown'))).toBe(false);
});

test('a plan cannot be bought any more for a deleted workspace', async () => {
  const workspace = await createWorkspace();
  const answer = await workspace.change('growth');
  const sessionId = ('url' in answer ? answer.url : '').split('/').at(-1) ?? '';

  await endPlanWithWorkspace(context, workspace.workspaceId);

  expect(() => fake.completeCheckout(sessionId)).toThrow('expired');
});
