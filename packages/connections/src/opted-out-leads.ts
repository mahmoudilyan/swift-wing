import type { AudienceLead } from '@swift-wing/database';
import { findLinkedin, findMailbox, listNames, readKnownLead } from './known-leads.ts';
import type { KnownLead } from './known-leads.ts';

export type BlockedDetails = Record<
  'linkedins' | 'mailboxes' | 'names' | 'phones',
  ReadonlySet<string>
>;

const nothing: BlockedDetails = {
  linkedins: new Set(),
  mailboxes: new Set(),
  names: new Set(),
  phones: new Set(),
};

function collectDetails(optedOut: readonly KnownLead[]): BlockedDetails {
  return {
    linkedins: new Set(optedOut.flatMap((lead) => findLinkedin(lead) ?? [])),
    mailboxes: new Set(optedOut.flatMap((lead) => findMailbox(lead) ?? [])),
    names: new Set(optedOut.flatMap(listNames).map(({ key }) => key)),
    phones: new Set(optedOut.flatMap(({ plain }) => plain.phone ?? [])),
  };
}

export function hasBlockedName(lead: KnownLead, { names }: BlockedDetails) {
  return names.size > 0 && listNames(lead).some(({ key }) => names.has(key));
}

function hasBlockedLinkedin(lead: KnownLead, { linkedins }: BlockedDetails) {
  return linkedins.size > 0 && linkedins.has(findLinkedin(lead) ?? '');
}

function isSamePerson(lead: KnownLead, blocked: BlockedDetails) {
  if (hasBlockedLinkedin(lead, blocked)) {
    return true;
  }
  const mailbox = findMailbox(lead);
  return mailbox === undefined ? hasBlockedName(lead, blocked) : blocked.mailboxes.has(mailbox);
}

export function splitOptedOut(known: readonly KnownLead[]) {
  let optedOut = known.filter(({ source }) => source.isOptedOut);
  let reachable = known.filter(({ source }) => !source.isOptedOut);
  let blocked = optedOut.length === 0 ? nothing : collectDetails(optedOut);
  let added = optedOut;
  while (added.length > 0) {
    const { true: same = [], false: others = [] } = Object.groupBy(reachable, (lead) =>
      isSamePerson(lead, blocked) ? 'true' : 'false',
    );
    added = same;
    optedOut = [...optedOut, ...same];
    reachable = others;
    blocked = collectDetails(optedOut);
  }
  return { optedOut, reachable, blocked };
}

export function findOptedOutLeads(leads: readonly AudienceLead[]): AudienceLead[] {
  return splitOptedOut(leads.map(readKnownLead)).optedOut.map(({ source }) => source);
}
