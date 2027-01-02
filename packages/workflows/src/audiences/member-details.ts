import { createHash } from 'node:crypto';
import { readIdentifiers, readMemberKey } from '@swift-wing/connections';
import type { ConnectionAccess, MatchDetails } from '@swift-wing/connections';
import type { BatchMember, KeptMember, PlannedMember, TargetRecord } from '@swift-wing/database';
import { z } from 'zod';

type Owner = Pick<TargetRecord, 'id' | 'workspaceId'>;

const text = z.string().optional();
const detailsSchema = z.object({
  emailHash: text,
  phoneHash: text,
  firstName: text,
  lastName: text,
  company: text,
  jobTitle: text,
  countryCode: text,
  agreedOn: text,
});

const nothing = {
  emailHash: undefined,
  phoneHash: undefined,
  firstName: undefined,
  lastName: undefined,
  company: undefined,
  jobTitle: undefined,
  countryCode: undefined,
};

function placeOf({ id, workspaceId }: Owner) {
  return { workspaceId, recordId: id, column: 'details' };
}

function requireVault({ vault }: ConnectionAccess) {
  if (vault === undefined) {
    throw new Error('CONNECTION_KEY is not set');
  }
  return vault;
}

function hash(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

function describeMember(details: MatchDetails) {
  const { agreedOn, ...person } = detailsSchema.parse(details);
  const stored = JSON.stringify({ ...person, agreedOn });
  return {
    stored,
    detailsHash: hash(JSON.stringify(person)),
    consentHash: agreedOn === undefined ? null : hash(stored),
  };
}

export function planMember(
  access: ConnectionAccess,
  owner: Owner,
  details: MatchDetails,
): PlannedMember[] {
  const memberKey = readMemberKey(details);
  if (memberKey === undefined) {
    return [];
  }
  const { stored, ...hashes } = describeMember(details);
  return [
    {
      memberKey,
      identifiers: readIdentifiers(details),
      details: requireVault(access).seal(stored, placeOf(owner)),
      ...hashes,
    },
  ];
}

function unseal(
  access: ConnectionAccess,
  owner: Owner,
  { id, details, sentDetails }: BatchMember,
): MatchDetails | undefined {
  const sealed = sentDetails ?? details;
  const opened = sealed === null ? undefined : requireVault(access).open(sealed, placeOf(owner));
  return opened === undefined
    ? undefined
    : { ...nothing, ...detailsSchema.parse(JSON.parse(opened)), memberId: id };
}

export function openDetails(
  access: ConnectionAccess,
  owner: Owner,
  member: BatchMember,
): MatchDetails {
  const [identifier] = member.identifiers;
  return (
    unseal(access, owner, member) ?? {
      ...nothing,
      memberId: member.id,
      emailHash: identifier,
      phoneHash: identifier,
    }
  );
}

function withoutName(details: MatchDetails): MatchDetails {
  const { company, countryCode, firstName, jobTitle, lastName } = nothing;
  return { ...details, company, countryCode, firstName, jobTitle, lastName };
}

export function leaveOutShared(
  details: MatchDetails,
  isShared: (identifier: string) => boolean,
): MatchDetails {
  const { emailHash, phoneHash } = details;
  const hides = (hash: string | undefined) => hash !== undefined && isShared(hash);
  const byName = readIdentifiers({ ...details, emailHash: undefined, phoneHash: undefined });
  const own = {
    ...(byName.some(isShared) ? withoutName(details) : details),
    emailHash: hides(emailHash) ? undefined : emailHash,
    phoneHash: hides(phoneHash) ? undefined : phoneHash,
  };
  return readIdentifiers(own).length === 0 ? details : own;
}

export type SentMember = KeptMember & { identifiers: readonly string[]; hasAgreed: boolean };

export function readSent(access: ConnectionAccess, owner: Owner, member: BatchMember): SentMember {
  const details = unseal(access, owner, member);
  const { consentHash, detailsHash } =
    details === undefined ? { consentHash: null, detailsHash: null } : describeMember(details);
  return {
    id: member.id,
    identifiers: details === undefined ? member.identifiers : readIdentifiers(details),
    hasAgreed: consentHash !== null,
    detailsHash,
    consentHash,
  };
}
