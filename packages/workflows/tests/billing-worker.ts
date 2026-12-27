import type { Directory, Mailer } from '@swift-wing/billing';
import { fakeSecretKey, startFakeStripe } from '@swift-wing/billing/testing';
import { createDatabase, ensureWorkspace, migrateDatabase } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { afterAll, vi } from 'vitest';
import { createBillingArea } from '../src/areas/billing-activities.ts';
import type { BillingTools } from '../src/areas/billing-activities.ts';
import type { AreaContext } from '../src/index.ts';
import { createAreaContext } from './area-context.ts';

export async function openBillingWorker({ cleaners }: Pick<BillingTools, 'cleaners'> = {}) {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  const clock = { at: new Date() };
  const now = () => clock.at;
  const fake = await startFakeStripe({
    now,
    plans: [
      { key: 'growth', name: 'Growth', monthlyCredits: 9000, monthlyPrice: 90, creditPrice: 9 },
    ],
  });
  afterAll(async () => {
    await close();
    await fake.stop();
  });
  const directory = {
    deleteOrganization: vi.fn<Directory['deleteOrganization']>(() => Promise.resolve()),
    findEmail: vi.fn<Directory['findEmail']>(() => Promise.resolve(null)),
    listMembers: vi.fn<Directory['listMembers']>(() =>
      Promise.resolve([
        { userId: 'user_ada', email: 'ada@example.com' },
        { userId: 'user_grace', email: 'grace@example.com' },
      ]),
    ),
    renameOrganization: vi.fn<Directory['renameOrganization']>(() => Promise.resolve()),
  };
  const send = vi.fn<Mailer['send']>(() => Promise.resolve());
  const log = vi.fn<AreaContext['log']>();

  function open(environment: NodeJS.ProcessEnv = {}) {
    const area = createBillingArea({
      ...(cleaners === undefined ? {} : { cleaners }),
      openDirectory: () => directory,
      openMailer: () => ({ send, close: () => undefined }),
      stripeServer: fake.server,
    })(createAreaContext({ database, environment, log, now }));
    const jobs = { ...area.maintenance, ...area.purge };
    return {
      names: Object.keys(jobs),
      run: async (name: string) => {
        await jobs[name]?.();
      },
    };
  }

  return {
    clock,
    createWorkspace: (clerkOrganizationId: string, monthlyAllowanceMicros = 2_000_000) =>
      ensureWorkspace(database, { clerkOrganizationId, monthlyAllowanceMicros }),
    database,
    directory,
    everything: {
      APP_URL: 'https://app.example.com',
      CLERK_SECRET_KEY: 'sk_test_example',
      EMAIL_FROM: 'hello@example.com',
      SMTP_URL: 'smtp://mail.example.com',
      STRIPE_PLANS: JSON.stringify(fake.planSettings),
      STRIPE_SECRET_KEY: fakeSecretKey,
    },
    fake,
    log,
    open,
    send,
  };
}
