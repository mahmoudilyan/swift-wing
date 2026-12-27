import { createCatalog, createStripe, describeEvent, processEvent } from '@swift-wing/billing';
import type {
  BillingContext,
  BillingSettings,
  Log,
  StripeServer,
  SyncContext,
} from '@swift-wing/billing';
import { recordStripeEvent } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';

export type ConnectedBilling = {
  context: BillingContext;
  receiveEvent: (body: Buffer, signature: string) => Promise<() => Promise<void>>;
};

type BillingConnection = {
  database: Database;
  log: Log;
  now: () => Date;
  onCreditsAdded: SyncContext['onCreditsAdded'];
  settings: BillingSettings;
  stripeServer?: StripeServer | undefined;
};

export function connectBilling({
  database,
  log,
  now,
  onCreditsAdded,
  settings,
  stripeServer,
}: BillingConnection): ConnectedBilling {
  const { appUrl, isTaxOn, plans, portalConfiguration, secretKey, webhookSecret } = settings;
  const stripe = createStripe(secretKey, stripeServer);
  const context: BillingContext = {
    appUrl,
    catalog: createCatalog({ log, plans, stripe }),
    database,
    isTaxOn,
    log,
    now,
    onCreditsAdded,
    plans,
    portalConfiguration,
    stripe,
  };
  return {
    context,
    receiveEvent: async (body, signature) => {
      const event = describeEvent(stripe.webhooks.constructEvent(body, signature, webhookSecret));
      const isNew = await recordStripeEvent(database, event);
      return async () => {
        if (isNew) {
          await processEvent(context, event);
        }
      };
    },
  };
}
