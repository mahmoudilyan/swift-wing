import type { Moments } from '../describe-time.ts';
import type { LoadedIntegrations } from './describe-integrations.ts';

export type IntegrationsOutlet = {
  loaded: LoadedIntegrations;
  moments: Moments;
  onDisconnect: (connectionId: string) => void;
};
