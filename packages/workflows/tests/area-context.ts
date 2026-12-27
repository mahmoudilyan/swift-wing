import { createDatabase } from '@swift-wing/database';
import type { AreaContext } from '../src/index.ts';

export function createAreaContext(overrides: Partial<AreaContext> = {}): AreaContext {
  return {
    database: createDatabase('postgres://127.0.0.1:1/unused', console.error).database,
    dataSource: { mode: 'off' },
    environment: {},
    log: () => undefined,
    now: () => new Date(),
    signalWithStart: () => Promise.resolve(true),
    ...overrides,
  };
}
