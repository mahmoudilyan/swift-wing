import type { ConnectionAccess, HubspotRecord, HubspotRecords } from '@swift-wing/connections';
import type { HubspotKeys } from '@swift-wing/shared';

const isKnown = (key: string | null) => key !== null;

export async function findInHubspot(
  access: ConnectionAccess,
  { connectionId, people }: { connectionId: string; people: readonly HubspotKeys[] },
): Promise<HubspotRecords> {
  const emails = people.map(({ email }) => email).filter(isKnown);
  const domains = people.map(({ domain }) => domain).filter(isKnown);
  if (emails.length + domains.length === 0) {
    return { people: new Map(), companies: new Map() };
  }
  return access.withAccessToken(connectionId, ({ accessToken }) => {
    const { hubspot } = access.platforms;
    if (hubspot === undefined) {
      throw new Error('HubSpot is not set up');
    }
    return hubspot.findRecords({ accessToken, emails, domains });
  });
}

export function listRecordsOf(
  { companies, people }: HubspotRecords,
  { domain, email }: HubspotKeys,
): HubspotRecord[] {
  return [people.get(email?.toLowerCase() ?? ''), companies.get(domain ?? '')].filter(
    (record) => record !== undefined,
  );
}
