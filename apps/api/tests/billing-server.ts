import type { Directory } from '@swift-wing/billing';
import { startFakeStripe } from '@swift-wing/billing/testing';
import type { FakeStripe } from '@swift-wing/billing/testing';
import { createDatabase, migrateDatabase } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { afterAll, vi } from 'vitest';
import { buildServer } from '../src/build-server.ts';
import { fakeBilling, planExamples } from './fake-billing.ts';
import { offlineTemporal } from './offline-temporal.ts';
import { clerk, createToken } from './session-tokens.ts';

type ServerOptions = { isBillingSetUp?: boolean };
type Method = 'GET' | 'PATCH' | 'POST';
type Person = { organizationId: string; role?: 'admin' | 'member'; userId?: string };

export async function startBillingServer({ isBillingSetUp = true }: ServerOptions = {}) {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  const clock = { at: new Date('2026-12-01T00:00:00Z') };
  const now = () => clock.at;
  const fake: FakeStripe = await startFakeStripe({ now, plans: planExamples });
  const directory = {
    deleteOrganization: vi.fn<Directory['deleteOrganization']>(() => Promise.resolve()),
    findEmail: vi.fn<Directory['findEmail']>(() => Promise.resolve('ada@example.com')),
    listMembers: vi.fn<Directory['listMembers']>(() => Promise.resolve([])),
    renameOrganization: vi.fn<Directory['renameOrganization']>(() => Promise.resolve()),
  };
  const logLines: string[] = [];
  const server = buildServer({
    billing: isBillingSetUp ? fakeBilling(fake) : null,
    clerk,
    database,
    directory,
    findOrganizationName: () => Promise.resolve('Kestrel Robotics'),
    isEmailSetUp: true,
    logger: { stream: { write: (line) => logLines.push(line) } },
    monthlyAllowanceMicros: 1_000_000,
    now,
    stripeServer: fake.server,
    temporal: offlineTemporal,
  });
  afterAll(async () => {
    await server.close();
    await close();
    await fake.stop();
  });

  function ask(person: Person, method: Method, url: string, payload?: object) {
    return server.inject({
      method,
      url,
      headers: { authorization: `Bearer ${createToken(person)}` },
      ...(payload === undefined ? {} : { payload }),
    });
  }

  return { ask, clock, database, directory, fake, logLines, server };
}
