import { countMessage, countOtherHost, findCollectingSite, storeVisit } from '@swift-wing/database';
import type { CollectingSite, Database } from '@swift-wing/database';
import { collectedMessageSchema, isPageBelow, isPrivatePage, readDomain } from '@swift-wing/shared';
import type { CollectedEvent } from '@swift-wing/shared';
import { isbot } from 'isbot';
import { isOfficeAddress } from './is-office-address.ts';
import type { createAddressLimit } from './limit-addresses.ts';

export type ReceivedVisit = {
  text: string;
  origin: string | undefined;
  userAgent: string | undefined;
  visitorAddresses: string;
  at: Date;
  takeFromAddress: ReturnType<typeof createAddressLimit>;
};

function readMessage(text: string) {
  try {
    return collectedMessageSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

function readHost(origin: string | undefined) {
  const url = URL.parse(origin ?? '');
  return url !== null && ['http:', 'https:'].includes(url.protocol)
    ? readDomain(url.hostname)
    : undefined;
}

function isUnder(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

function isWanted(event: CollectedEvent, { quietPaths, readsForms }: CollectingSite) {
  if (event.kind === 'leave' || event.kind === 'identify') {
    return true;
  }
  const { kind, path } = event;
  return (
    (kind === 'page' || readsForms) &&
    !isPrivatePage(path) &&
    !quietPaths.some((quiet) => isPageBelow(path, quiet))
  );
}

function isPerson(userAgent: string | undefined) {
  return userAgent !== undefined && userAgent !== '' && !isbot(userAgent);
}

function listWanted(
  { events }: { events: readonly CollectedEvent[] },
  site: CollectingSite,
  visitorAddresses: string,
) {
  return isOfficeAddress(visitorAddresses, site.officeAddresses)
    ? []
    : events.filter((event) => isWanted(event, site));
}

export async function receiveVisit(
  database: Database,
  { at, origin, takeFromAddress, text, userAgent, visitorAddresses }: ReceivedVisit,
): Promise<void> {
  const host = readHost(origin);
  const message = host === undefined || !isPerson(userAgent) ? undefined : readMessage(text);
  if (host === undefined || message === undefined) {
    return;
  }
  const site = await findCollectingSite(database, message.key);
  if (site === undefined) {
    return;
  }
  const { siteId, workspaceId } = site;
  if (!isUnder(host, site.domain)) {
    await countOtherHost(database, { siteId, host, at });
    return;
  }
  const events = listWanted(message, site, visitorAddresses);
  if (events.length === 0) {
    return;
  }
  const visitorId = message.visitor;
  const count = { siteId, visitorId, at, events: message.events.length };
  if (takeFromAddress({ ...count, visitorAddresses }) && (await countMessage(database, count))) {
    await storeVisit(database, { siteId, workspaceId, visitorId, events, at });
  }
}
