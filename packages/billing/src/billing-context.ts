import type { Database } from '@swift-wing/database';
import type Stripe from 'stripe';
import type { ReadCatalog } from './load-catalog.ts';
import type { Log } from './log.ts';
import type { Plans } from './plans.ts';
import type { BillingSettings } from './read-settings.ts';

export type SyncContext = {
  database: Database;
  log: Log;
  now: () => Date;
  onCreditsAdded: (workspaceId: string) => Promise<void>;
  plans: Plans;
  stripe: Stripe;
};

export type BillingContext = SyncContext &
  Pick<BillingSettings, 'appUrl' | 'isTaxOn' | 'portalConfiguration'> & { catalog: ReadCatalog };

export type Buyer = {
  workspaceId: string;
  name: string;
  findEmail: () => Promise<string | null>;
};
