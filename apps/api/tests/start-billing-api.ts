import type { Directory } from '@swift-wing/billing';
import { signEvent, startFakeStripe } from '@swift-wing/billing/testing';
import { claimDataSource, createDatabase, migrateDatabase } from '@swift-wing/database';
import { startPostgres } from '@swift-wing/database-testing';
import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';
import { buildServer } from '../src/build-server.ts';
import { environmentSchema } from '../src/environment.ts';
import { createScenarios, scenarioSchema } from './billing-scenarios.ts';
import { fakeBilling, planExamples } from './fake-billing.ts';
import { offlineTemporal } from './offline-temporal.ts';

const monthlyAllowanceMicros = 10_000_000;
const { connectionString, stop } = await startPostgres();
const { APP_URL, CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, HOST, PORT } = parseEnvironment(
  environmentSchema.extend({ APP_URL: z.url() }),
  { ...process.env, DATABASE_URL: connectionString },
);
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
await claimDataSource(database, { mode: 'live', at: new Date() });

const clock = { at: new Date('2026-12-20T00:00:00Z') };
const now = () => clock.at;
const fake = await startFakeStripe({ now, plans: planExamples, creditPriceWithoutPlan: 3000 });
const directory: Directory = {
  deleteOrganization: () => Promise.resolve(),
  findEmail: () => Promise.resolve('ines@kestrelrobotics.example'),
  listMembers: () => Promise.resolve([]),
  renameOrganization: () => Promise.resolve(),
};
const known = { organizationId: '' };
const server = buildServer({
  billing: fakeBilling(fake, APP_URL),
  clerk: { publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: CLERK_SECRET_KEY },
  database,
  directory,
  findOrganizationName: (organizationId) => {
    known.organizationId = organizationId;
    return Promise.resolve('Kestrel Robotics');
  },
  findUserName: () => Promise.resolve('Ines Falk'),
  isEmailSetUp: true,
  monthlyAllowanceMicros,
  now,
  stripeServer: fake.server,
  temporal: offlineTemporal,
});
const scenarios = createScenarios({ clock, database, fake, monthlyAllowanceMicros });

server.post('/test/scenario', async (request, reply) => {
  const wanted = scenarioSchema.omit({ organizationId: true }).parse(request.body);
  await scenarios.prepare({ ...wanted, organizationId: known.organizationId });
  return reply.code(204).send();
});

server.post('/test/checkout', (request) => {
  const { address, isSlow } = z
    .object({ address: z.url(), isSlow: z.boolean().default(false) })
    .parse(request.body);
  const { id } = fake.completeCheckout(address.split('/').at(-1) ?? '', { isSlow });
  return { address: `/settings/plan?checkout=${id}`, id };
});

server.post('/test/settled-checkout', async (request, reply) => {
  fake.settleCheckout(z.object({ id: z.string() }).parse(request.body).id);
  return reply.code(204).send();
});

server.post('/test/stripe', async (request, reply) => {
  const { isDown } = z.object({ isDown: z.boolean() }).parse(request.body);
  if (isDown) {
    fake.fail(/./, 'down');
  } else {
    fake.recover();
  }
  return reply.code(204).send();
});

server.post('/test/events', async () => {
  const statuses: number[] = [];
  for (const event of scenarios.takeEvents()) {
    const { body, signature } = signEvent(event);
    const { status } = await fetch(new URL('/webhooks/stripe', APP_URL), {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json', 'stripe-signature': signature },
    });
    statuses.push(status);
  }
  return { statuses };
});

server.addHook('onClose', async () => {
  await close();
  await fake.stop();
  await stop();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
