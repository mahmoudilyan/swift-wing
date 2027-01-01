import { leadKeys, toGoogleEmail } from '@swift-wing/shared';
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
import type { LeadTexts } from './read-lead-values.ts';

export type LeadBlocks = { isOptedOut: boolean; isNameBlocked: boolean; isPhoneBlocked: boolean };

type KnownLead = { lead: LeadTexts; phone: PhoneDetails | null };

const nothingBlocked: LeadBlocks = {
  isOptedOut: false,
  isNameBlocked: false,
  isPhoneBlocked: false,
};
const googleMail = /@(?:gmail|googlemail)\.com$/;

function readKeys(lead: LeadTexts) {
  return leadKeys({ ...lead, work_email: lead.work_email?.replaceAll(/\s/g, '') ?? null });
}

function readMailbox({ kind, key }: LeadKey) {
  return kind === 'email' && googleMail.test(key) ? toGoogleEmail(key) : undefined;
}

async function listGoogleMailboxes(
  database: Pick<Database, 'select'>,
  workspaceId: string,
  keys: readonly LeadKey[],
) {
  const isNeeded = keys.some((key) => readMailbox(key) !== undefined);
  const emails = isNeeded ? await listDoNotContactEmails(database, workspaceId) : [];
  return new Set(emails.flatMap((key) => readMailbox({ kind: 'email', key }) ?? []));
}

export async function addAudienceBlocks<Lead extends KnownLead>(
  database: Pick<Database, 'select'>,
  { workspaceId, leads }: { workspaceId: string; leads: readonly Lead[] },
): Promise<(Lead & LeadBlocks)[]> {
  const phones = leads.flatMap(({ phone }) => phone?.e164 ?? []);
  const [hasEntries, blockedPhones] = await Promise.all([
    hasDoNotContact(database, workspaceId),
    findBlockedPhones(database, { workspaceId, phones }),
  ]);
  if (!hasEntries && blockedPhones.size === 0) {
    return leads.map((lead) => ({ ...lead, ...nothingBlocked }));
  }
  const keyed = leads.map((lead) => ({ lead, keys: readKeys(lead.lead) }));
  const keys = keyed.flatMap(({ keys: own }) => own);
  const [entries, mailboxes] = await Promise.all([
    findDoNotContact(database, { workspaceId, keys }),
    listGoogleMailboxes(database, workspaceId, keys),
  ]);
  return keyed.map(({ lead, keys: own }) => {
    const isPhoneBlocked = blockedPhones.has(lead.phone?.e164 ?? '');
    return {
      ...lead,
      isOptedOut:
        entries.find(own) !== undefined ||
        own.some((key) => mailboxes.has(readMailbox(key) ?? '')) ||
        (isPhoneBlocked && own.length === 0),
      isNameBlocked: own.some((key) => !isStrongKey(key) && entries.isListed(key)),
      isPhoneBlocked,
    };
  });
}
