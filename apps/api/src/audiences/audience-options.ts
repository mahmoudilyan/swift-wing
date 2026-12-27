import type { ConnectionOptions } from '../connections/connection-options.ts';
import type { FindUserName } from '../create-user-names.ts';

export type AudienceOptions = Omit<ConnectionOptions, 'log'> & {
  findUserName: FindUserName;
  isEnrichmentAvailable: () => Promise<boolean>;
};
