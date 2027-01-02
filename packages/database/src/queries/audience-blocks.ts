import { leadKeys, readMailbox } from '@swift-wing/shared';
import type { LeadKey } from '@swift-wing/shared';
import type { PhoneDetails } from '@swift-wing/shared/phone';
import type { Database } from '../create-database.ts';
import { findBlockedPhones } from './blocked-phones.ts';
import {
  findDoNotContact,
  hasDoNotContact,
  isStrongKey,
  listDoNotContactEmails,
} from './do-not-contact.ts';
import type { OptedOutPeople } from './opted-out-people.ts';
import type { LeadTexts } from './read-lead-values.ts';

export type LeadBlocks = { isOptedOut: boolean; isNameBlocked: boolean; isPhoneBlocked: boolean };

type KnownLead = { rowId: string; lead: LeadTexts; phone: PhoneDetails | null };

const nothingBlocked: LeadBlocks = {
  isOptedOut: false,
  isNameBlocked: false,
  isPhoneBlocked: false,
};

function toText({ kind, key }: LeadKey) {
  return `${kind} ${kind === 'email' ? readMailbox(key) : key}`;
}

function isAtGoogle({ kind, key }: LeadKey) {
  return kind === 'email' && readMailbox(key).endsWith('@gmail.com');
}

async function listMailboxes(
  database: Pick<Database, 'select'>,
  workspaceId: string,
  keys: readonly LeadKey[],
) {
  const emails = keys.some(isAtGoogle) ? await listDoNotContactEmails(database, workspaceId) : [];
  return emails.map((key) => ({ kind: 'email' as const, key }));
}

export async function addAudienceBlocks<Lead extends KnownLead>(
  database: Pick<Database, 'select'>,
  {
    workspaceId,
    leads,
    optedOut,
  }: { workspaceId: string; leads: readonly Lead[]; optedOut: OptedOutPeople },
): Promise<(Lead & LeadBlocks)[]> {
  const phones = leads.flatMap(({ phone }) => phone?.e164 ?? []);
  const [hasEntries, blockedPhones] = await Promise.all([
    hasDoNotContact(database, workspaceId),
    findBlockedPhones(database, { workspaceId, phones }),
  ]);
  if (!hasEntries && blockedPhones.size === 0) {
    return leads.map((lead) => ({ ...lead, ...nothingBlocked }));
  }
  const keyed = leads.map((lead) => ({ lead, keys: leadKeys(lead.lead) }));
  const keys = keyed.flatMap(({ keys: own }) => own);
  const [entries, mailboxes] = await Promise.all([
    findDoNotContact(database, { workspaceId, keys }),
    listMailboxes(database, workspaceId, keys),
  ]);
  const known = new Set([...mailboxes, ...optedOut.keys].map(toText));
  const isKnown = (key: LeadKey) => known.has(toText(key));
  return keyed.map(({ lead, keys: own }) => {
    const isPhoneBlocked = blockedPhones.has(lead.phone?.e164 ?? '');
    const names = own.filter((key) => !isStrongKey(key));
    const isNameBlocked = names.some((key) => entries.isListed(key) || isKnown(key));
    const hasEmail = own.some(({ kind }) => kind === 'email');
    return {
      ...lead,
      isOptedOut:
        entries.find(own) !== undefined ||
        optedOut.rowIds.has(lead.rowId) ||
        own.some((key) => isStrongKey(key) && isKnown(key)) ||
        (isNameBlocked && !hasEmail) ||
        (isPhoneBlocked && own.length === 0),
      isNameBlocked,
      isPhoneBlocked,
    };
  });
}
