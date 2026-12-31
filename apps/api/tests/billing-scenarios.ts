import {
  buyCredits,
  changePlan,
  createCatalog,
  createStripe,
  previewPlan,
  processEvent,
} from '@swift-wing/billing';
import type { BillingContext } from '@swift-wing/billing';
import { fakeSecretKey } from '@swift-wing/billing/testing';
import type { FakeEvent, FakeStripe } from '@swift-wing/billing/testing';
import {
  addUsage,
  ensureWorkspace,
  findBillingAccount,
  lockCredits,
  reserveSearchCredits,
  settleSearchCredits,
  spendSignalCredits,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { microsPerCredit } from '@swift-wing/shared';
import { z } from 'zod';
import { removeWorkspace } from './remove-workspace.ts';

export const scenarioSchema = z.object({
  organizationId: z.string(),
  name: z.enum(['free', 'growth', 'out-of-credits', 'payment-failed']),
  card: z.enum(['declined', 'ok', 'requires_action']).default('ok'),
});

type Scenario = z.output<typeof scenarioSchema>;

type ScenarioOptions = {
  clock: { at: Date };
  database: Database;
  fake: FakeStripe;
  monthlyAllowanceMicros: number;
};

type Spending = {
  workspaceId: string;
  month: string;
  lookups: number;
  people?: number;
  companies?: number;
  signals?: number;
};

const today = '2026-12-20T00:00:00Z';

export function createScenarios({
  clock,
  database,
  fake,
  monthlyAllowanceMicros,
}: ScenarioOptions) {
  const stripe = createStripe(fakeSecretKey, fake.server);
  const log: BillingContext['log'] = (level, message, details) => {
    console.warn(level, message, details);
  };
  const context: BillingContext = {
    appUrl: 'https://app.example.com',
    catalog: createCatalog({ log, plans: fake.planSettings, stripe }),
    database,
    isTaxOn: false,
    log,
    now: () => clock.at,
    onCreditsAdded: () => Promise.resolve(),
    plans: fake.planSettings,
    portalConfiguration: 'bpc_fake',
    stripe,
  };

  function takeEvents(): FakeEvent[] {
    return fake.store.events.splice(0);
  }

  async function settleEvents() {
    while (fake.store.events.length > 0) {
      for (const { data, id, type } of takeEvents()) {
        const { customer = null, id: objectId, object } = data.object;
        const customerId = object === 'customer' ? objectId : customer;
        await processEvent(context, { id, type, objectId, customerId });
      }
    }
  }

  async function moveTo(date: string) {
    clock.at = new Date(date);
    fake.renewAll();
    await settleEvents();
  }

  async function startPlan(workspaceId: string, planKey: string, card: Scenario['card'] = 'ok') {
    const buyer = {
      workspaceId,
      name: 'Kestrel Robotics',
      findEmail: () => Promise.resolve('ada@example.com'),
    };
    const { amountDue, prorationDate } = await previewPlan(context, { planKey, workspaceId });
    const answer = await changePlan(context, buyer, { planKey, amountDue, prorationDate });
    if (answer.status !== 'redirect') {
      throw new Error('The first plan did not go through Checkout');
    }
    const { subscription } = fake.completeCheckout(answer.url.split('/').at(-1) ?? '', {
      behaviour: card,
    });
    await settleEvents();
    return { buyer, subscription };
  }

  function spend({ companies = 0, lookups, people = 0, signals = 0, ...month }: Spending) {
    return database.transaction(async (transaction) => {
      await lockCredits(transaction, month);
      await addUsage(transaction, month, {
        reservedMicros: 0,
        spentMicros: lookups * microsPerCredit,
      });
      for (const [kind, credits] of [
        ['people', people],
        ['companies', companies],
      ] as const) {
        const micros = credits * microsPerCredit;
        await reserveSearchCredits(transaction, { ...month, micros });
        await settleSearchCredits(transaction, {
          ...{ ...month, kind, releasedMicros: micros, spentMicros: micros },
        });
      }
      await spendSignalCredits(transaction, { ...month, spentMicros: signals * microsPerCredit });
    });
  }

  async function growForThreeMonths(workspaceId: string) {
    await moveTo('2026-10-01T00:00:00Z');
    const { subscription } = await startPlan(workspaceId, 'starter');
    fake.cancelInPortal(subscription ?? '');
    await moveTo('2026-11-01T00:00:00Z');
    const { buyer } = await startPlan(workspaceId, 'growth');
    await moveTo('2026-11-18T09:00:00Z');
    await buyCredits(context, buyer, {
      credits: 1000,
      amount: 1800,
      requestId: crypto.randomUUID(),
      useSavedMethod: true,
    });
    await settleEvents();
    await spend({ workspaceId, month: '2026-11-01', lookups: 11_000 });
  }

  async function changeCard(workspaceId: string, card: Scenario['card']) {
    const account = await findBillingAccount(database, workspaceId);
    fake.addCard(account?.stripeCustomerId ?? '', { behaviour: card });
    await settleEvents();
  }

  return {
    context,
    takeEvents,
    prepare: async ({ card, name, organizationId }: Scenario) => {
      fake.recover();
      await removeWorkspace(database, { organizationId, at: clock.at });
      clock.at = new Date(today);
      const workspaceId = await ensureWorkspace(database, {
        clerkOrganizationId: organizationId,
        monthlyAllowanceMicros,
        findName: () => Promise.resolve('Kestrel Robotics'),
      });
      if (name === 'free') {
        return;
      }
      await growForThreeMonths(workspaceId);
      if (name === 'payment-failed') {
        await changeCard(workspaceId, 'declined');
      }
      await moveTo('2026-12-01T00:00:00Z');
      clock.at = new Date(today);
      if (name === 'growth') {
        const parts = { lookups: 3153, people: 1600, companies: 760, signals: 140 };
        await spend({ workspaceId, month: '2026-12-01', ...parts });
      }
      if (name === 'out-of-credits') {
        await spend({ workspaceId, month: '2026-12-01', lookups: 9000, people: 1000 });
      }
      if (card !== 'ok') {
        await changeCard(workspaceId, card);
      }
    },
  };
}
