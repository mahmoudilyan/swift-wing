import { randomUUID } from 'node:crypto';
import {
  createDatabase,
  ensureWorkspace,
  findBillingAccount,
  findCredits,
  migrateDatabase,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { monthOf } from '@swift-wing/shared';
import { afterAll, vi } from 'vitest';
import {
  buyCredits,
  changePlan,
  createCatalog,
  createStripe,
  describeBilling,
  describeEvent,
  previewPlan,
  processEvent,
} from '../src/index.ts';
import type { BillingContext } from '../src/index.ts';
import {
  fakeSecretKey,
  fakeWebhookSecret,
  signEvent,
  startFakeStripe,
} from '../src/testing/index.ts';
import type { FakeEvent } from '../src/testing/index.ts';

export const plans = [
  { key: 'starter', name: 'Starter', monthlyCredits: 2500, monthlyPrice: 4900, creditPrice: 2400 },
  {
    key: 'growth',
    name: 'Growth',
    monthlyCredits: 10_000,
    monthlyPrice: 14_900,
    creditPrice: 1800,
  },
  { key: 'scale', name: 'Scale', monthlyCredits: 40_000, monthlyPrice: 39_900, creditPrice: 1200 },
];

type FixtureOptions = { creditPriceWithoutPlan?: number };

export async function openBilling(options: FixtureOptions = {}) {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  const clock = { at: new Date('2026-12-01T00:00:00Z') };
  const now = () => clock.at;
  const fake = await startFakeStripe({ now, plans, ...options });
  afterAll(async () => {
    await fake.stop();
    await close();
  });
  const log = vi.fn<BillingContext['log']>();
  const onCreditsAdded = vi.fn<BillingContext['onCreditsAdded']>(() => Promise.resolve());
  const stripe = createStripe(fakeSecretKey, fake.server);
  const catalog = createCatalog({ log, plans: fake.planSettings, stripe });
  const context: BillingContext = {
    appUrl: 'https://app.example.com',
    catalog,
    database,
    isTaxOn: false,
    log,
    now,
    onCreditsAdded,
    plans: fake.planSettings,
    portalConfiguration: 'bpc_fake',
    stripe,
  };

  async function handle(events: readonly FakeEvent[]) {
    for (const event of events) {
      await processEvent(context, describeEvent(parseEvent(event)));
    }
  }

  function parseEvent(event: FakeEvent) {
    const { body, signature } = signEvent(event);
    return stripe.webhooks.constructEvent(body, signature, fakeWebhookSecret);
  }

  async function deliver() {
    await handle(fake.store.events.splice(0));
  }

  async function createWorkspace(monthlyAllowanceMicros: number | null = 1_000_000) {
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId: `org_${randomUUID()}`,
      monthlyAllowanceMicros,
    });
    const buyer = {
      workspaceId,
      name: 'Workspace',
      findEmail: () => Promise.resolve('ada@example.com'),
    };
    const change = async (planKey: string) => {
      const { amountDue, prorationDate } = await previewPlan(context, { planKey, workspaceId });
      return changePlan(context, buyer, { planKey, amountDue, prorationDate });
    };
    const readAccount = async () => {
      const account = await findBillingAccount(database, workspaceId);
      if (account === undefined) {
        throw new Error('The workspace has no billing account');
      }
      return account;
    };
    return {
      buyer,
      workspaceId,
      change,
      readAccount,
      buy: (credits: 1000 | 5000 | 10_000, amount: number, requestId: string = randomUUID()) =>
        buyCredits(context, buyer, { credits, amount, requestId, useSavedMethod: true }),
      describe: (checkoutId?: string) =>
        describeBilling(context, { workspaceId, isAdmin: true, checkoutId }),
      readCredits: async () => {
        const month = monthOf(clock.at);
        const credits = await findCredits(database, { workspaceId, month });
        return (credits?.allowanceMicros ?? 0) / 1000;
      },
      startPlan: async (planKey: string, card = {}) => {
        const answer = await change(planKey);
        if (answer.status !== 'redirect') {
          throw new Error('The first plan did not go through Checkout');
        }
        const { id } = fake.completeCheckout(answer.url.split('/').at(-1) ?? '', card);
        await deliver();
        return id;
      },
    };
  }

  return { clock, context, createWorkspace, deliver, fake, handle };
}

export type TestWorkspace = Awaited<
  ReturnType<Awaited<ReturnType<typeof openBilling>>['createWorkspace']>
>;
