import { createDatabase } from '@swift-wing/database';
import type { AreaContext } from '../src/index.ts';

export function createAreaContext(overrides: Partial<AreaContext> = {}): AreaContext {
  return {
    checkSite: () => Promise.reject(new Error('No website may be read')),
    database: createDatabase('postgres://127.0.0.1:1/unused', console.error).database,
    dataSource: { mode: 'off' },
    environment: {},
    log: () => undefined,
    now: () => new Date(),
    readCareers: () => Promise.reject(new Error('No website may be read')),
    signalDailyLimitMicros: 0,
    signalWithStart: () => Promise.resolve(true),
    ...overrides,
  };
}
