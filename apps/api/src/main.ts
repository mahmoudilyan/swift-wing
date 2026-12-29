import { readBillingSettings } from '@swift-wing/billing';
import { readConnectionSettings, readWebhookSettings } from '@swift-wing/connections';
import { createDatabase } from '@swift-wing/database';
import { parseEnvironment } from '@swift-wing/shared';
import { buildServer } from './build-server.ts';
import { createOrganizationNames } from './create-organization-names.ts';
import { environmentSchema } from './environment.ts';

const {
  CLERK_PUBLISHABLE_KEY,
  CLERK_SECRET_KEY,
  DATABASE_URL,
  DEFAULT_MONTHLY_ALLOWANCE_MICROS,
  HOST,
  PORT,
  STORE_PACE_SECONDS,
  TEMPORAL_ADDRESS,
  TEMPORAL_NAMESPACE,
} = parseEnvironment(environmentSchema, process.env);
const monthlyAllowanceMicros = DEFAULT_MONTHLY_ALLOWANCE_MICROS ?? null;
const billing = readBillingSettings(process.env, monthlyAllowanceMicros);
const clerk = { publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: CLERK_SECRET_KEY };
const { database, close } = createDatabase(DATABASE_URL, (error) => {
  server.log.error({ reason: error.message }, 'A Postgres connection was lost');
});
const server = buildServer({
  ...billing,
  clerk,
  connections: readConnectionSettings(process.env),
  database,
  findOrganizationName: createOrganizationNames(clerk),
  logger: true,
  monthlyAllowanceMicros,
  storeSeconds: STORE_PACE_SECONDS,
  temporal: { address: TEMPORAL_ADDRESS, namespace: TEMPORAL_NAMESPACE },
  webhooks: readWebhookSettings(process.env),
});

if (monthlyAllowanceMicros === null) {
  server.log.warn(
    'DEFAULT_MONTHLY_ALLOWANCE_MICROS is not set, so new workspaces have no spending limit',
  );
}

server.addHook('onClose', close);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
