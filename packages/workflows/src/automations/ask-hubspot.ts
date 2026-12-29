import { PlatformError } from '@swift-wing/connections';
import type { ConnectionAccess } from '@swift-wing/connections';
import type { HubspotAsk } from '@swift-wing/database';
import { findInHubspot, listRecordsOf } from '../hubspot/find-in-hubspot.ts';

type HubspotAnswer =
  | { kind: 'answered'; isInHubspot: boolean }
  | { kind: 'no_answer'; retryAfterMs: number | undefined };

export async function askHubspot(
  access: ConnectionAccess,
  { connectionId, keys }: Pick<HubspotAsk, 'connectionId' | 'keys'>,
): Promise<HubspotAnswer> {
  try {
    const records = await findInHubspot(access, { connectionId, people: [keys] });
    return { kind: 'answered', isInHubspot: listRecordsOf(records, keys).length > 0 };
  } catch (error) {
    if (error instanceof PlatformError) {
      return { kind: 'no_answer', retryAfterMs: error.retryAfterMs };
    }
    throw error;
  }
}
