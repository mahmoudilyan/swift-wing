import type { LeadKey } from '@swift-wing/shared';
import type { Transaction } from '../create-database.ts';
import { listPhonesOfPeople } from './blocked-phones.ts';
import {
  addPhonesOfEntries,
  addToDoNotContact,
  findDoNotContact,
  hasDoNotContact,
  isStrongKey,
  listKeysOfPeople,
} from './do-not-contact.ts';
import type { DoNotContactEntries } from './do-not-contact.ts';
import { readInternationalPhone } from './international-phone.ts';
import type { LeadTexts } from './read-lead-values.ts';

type KnownLead = { rowId: string; keys: readonly LeadKey[]; lead: LeadTexts };
type KnownLeads = {
  workspaceId: string;
  rows: readonly KnownLead[];
  people: ReadonlyMap<string, string>;
};

function readOwnPhone({ lead: { country, phone } }: KnownLead) {
  return phone === null ? null : readInternationalPhone(phone, country);
}

function isMissingKeys(entries: DoNotContactEntries, strongKeys: readonly LeadKey[]) {
  return (
    entries.findByStrongKey(strongKeys).length > 1 ||
    strongKeys.some((key) => entries.findByStrongKey([key]).length === 0)
  );
}

export async function blockKnownPeople(
  transaction: Transaction,
  { workspaceId, rows, people }: KnownLeads,
): Promise<void> {
  if (!(await hasDoNotContact(transaction, workspaceId))) {
    return;
  }
  const keysOfPeople = Map.groupBy(
    await listKeysOfPeople(transaction, [...new Set(people.values())]),
    ({ personId }) => personId,
  );
  const known = rows.map((row) => {
    const personId = people.get(row.rowId) ?? '';
    const ofPerson = (keysOfPeople.get(personId) ?? []).map(({ kind, key }) => ({ kind, key }));
    return { row, personId, allKeys: [...row.keys, ...ofPerson] };
  });
  const entries = await findDoNotContact(transaction, {
    workspaceId,
    keys: known.flatMap(({ allKeys }) => allKeys),
  });
  const blocked = known.filter(
    ({ row, allKeys }) => (entries.find(row.keys) ?? entries.find(allKeys)) !== undefined,
  );
  if (blocked.length === 0) {
    return;
  }
  const blockedPeople = new Map(
    blocked
      .filter(({ allKeys }) => entries.find(allKeys) !== undefined)
      .map(({ personId, allKeys }) => [personId, allKeys]),
  );
  for (const knownBy of blockedPeople.values()) {
    const strongKeys = knownBy.filter(isStrongKey);
    if (isMissingKeys(entries, strongKeys)) {
      await addToDoNotContact(transaction, { workspaceId, leadKeys: strongKeys, knownBy });
    }
  }
  const phones = Map.groupBy(
    await listPhonesOfPeople(transaction, [...blockedPeople.keys()]),
    ({ personId }) => personId,
  );
  await addPhonesOfEntries(transaction, {
    workspaceId,
    leads: blocked.flatMap(({ row, personId, allKeys }) => [
      { keys: row.keys, phone: readOwnPhone(row) },
      ...[...new Set(phones.get(personId)?.map(({ phone }) => phone))].map((phone) => ({
        keys: allKeys,
        phone,
      })),
    ]),
  });
}
