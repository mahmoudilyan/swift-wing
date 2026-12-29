import { dataSourceEnvironmentSchema } from '@swift-wing/enrichment';
import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';

export const connectionSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  TEMPORAL_ADDRESS: z.string().min(1).default('127.0.0.1:7233'),
  TEMPORAL_NAMESPACE: z.string().min(1).default('default'),
});

const signalChecksSchema = z.object({
  SIGNAL_DAILY_LIMIT_MICROS: z
    .string()
    .regex(/^\d{1,15}$/, 'Give a whole number of millionths of a dollar.')
    .transform(Number)
    .default(5_000_000),
});

const healthSchema = z.object({
  HEALTH_PORT: z.coerce.number().int().min(1).max(65_535).optional(),
});

export function readSettings(environment: NodeJS.ProcessEnv) {
  const { DATABASE_URL, TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE } = parseEnvironment(
    connectionSchema,
    environment,
  );
  return {
    databaseUrl: DATABASE_URL,
    temporal: { address: TEMPORAL_ADDRESS, namespace: TEMPORAL_NAMESPACE },
    signalDailyLimitMicros: parseEnvironment(signalChecksSchema, environment)
      .SIGNAL_DAILY_LIMIT_MICROS,
    healthPort: parseEnvironment(healthSchema, environment).HEALTH_PORT,
    dataSource: parseEnvironment(dataSourceEnvironmentSchema, environment),
  };
}
