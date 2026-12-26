import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';
import { migrateDatabase } from './migrate-database.ts';

const { DATABASE_URL } = parseEnvironment(z.object({ DATABASE_URL: z.url() }), process.env);
await migrateDatabase(DATABASE_URL);
