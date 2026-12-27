import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';

parseEnvironment(z.object({ CLERK_SECRET_KEY: z.string().startsWith('sk_') }), process.env);
