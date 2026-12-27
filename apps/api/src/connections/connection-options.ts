import type { ConnectionAccess } from '@swift-wing/connections';
import type { Database } from '@swift-wing/database';
import type { Log, SignalWithStart } from '@swift-wing/workflows/client';
import type { RequireWorkspace } from '../require-workspace.ts';

export type ConnectionOptions = {
  access: ConnectionAccess;
  database: Database;
  log: Log;
  requireWorkspace: RequireWorkspace;
  signalWithStart: SignalWithStart;
};
