import { storePaceSchema } from '@swift-wing/shared';
import { z } from 'zod';

export const environmentSchema = z.object({
  CLERK_PUBLISHABLE_KEY: z.string().startsWith('pk_'),
  CLERK_SECRET_KEY: z.string().startsWith('sk_'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DEFAULT_MONTHLY_ALLOWANCE_MICROS: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int())
    .optional(),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  TEMPORAL_ADDRESS: z.string().min(1).default('127.0.0.1:7233'),
  TEMPORAL_NAMESPACE: z.string().min(1).default('default'),
  ...storePaceSchema.shape,
});
