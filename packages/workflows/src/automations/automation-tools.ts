import type { ConnectionAccess, FindAddresses, WebhookSettings } from '@swift-wing/connections';
import type { Database } from '@swift-wing/database';
import type { SignalWithStart } from '../client/create-signaler.ts';
import type { Log } from '../client/log.ts';

export type AutomationTools = {
  access: ConnectionAccess;
  database: Database;
  findAddresses?: FindAddresses | undefined;
  log: Log;
  now: () => Date;
  signalWithStart: SignalWithStart;
  webhooks: WebhookSettings;
};
