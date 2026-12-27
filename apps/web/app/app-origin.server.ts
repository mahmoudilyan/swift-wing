import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';

const schema = z.object({ APP_URL: z.url({ protocol: /^https?$/ }).optional() });

export function findAppOrigin(environment: NodeJS.ProcessEnv) {
  const { APP_URL } = parseEnvironment(schema, environment);
  return APP_URL === undefined ? null : new URL(APP_URL).origin;
}

export const appOrigin = findAppOrigin(process.env);
