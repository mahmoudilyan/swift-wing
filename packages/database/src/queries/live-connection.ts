import { inArray } from 'drizzle-orm';
import { connections } from '../schema/index.ts';

export const isLiveConnection = inArray(connections.status, ['connected', 'signed_out']);
