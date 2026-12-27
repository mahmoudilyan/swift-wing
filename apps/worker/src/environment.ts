import { dataSourceEnvironmentSchema } from '@swift-wing/enrichment';
import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';

export const connectionSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  TEMPORAL_ADDRESS: z.string().min(1).default('127.0.0.1:7233'),
  TEMPORAL_NAMESPACE: z.string().min(1).default('default'),
});

export function readSettings(environment: NodeJS.ProcessEnv) {
  const { DATABASE_URL, TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE } = parseEnvironment(
    connectionSchema,
    environment,
  );
  return {
    databaseUrl: DATABASE_URL,
    temporal: { address: TEMPORAL_ADDRESS, namespace: TEMPORAL_NAMESPACE },
    dataSource: parseEnvironment(dataSourceEnvironmentSchema, environment),
  };
}
