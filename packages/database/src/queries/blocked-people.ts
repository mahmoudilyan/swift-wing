import type { LeadKey } from '@swift-wing/shared';
import type { Transaction } from '../create-database.ts';
import { listPhonesOfPeople } from './blocked-phones.ts';
import {
  addPhonesOfEntries,
  addToDoNotContact,
  findDoNotContact,
  hasDoNotContact,
  listStrongKeys,
} from './do-not-contact.ts';
import { readInternationalPhone } from './international-phone.ts';
import type { LeadTexts } from './read-lead-values.ts';

type KnownLead = { rowId: string; keys: readonly LeadKey[]; lead: LeadTexts };
type KnownLeads = {
  workspaceId: string;
  rows: readonly KnownLead[];
  people: ReadonlyMap<string, string>;
};
type Entries = Awaited<ReturnType<typeof findDoNotContact>>;

function readOwnPhone({ lead: { country, phone } }: KnownLead) {
  return phone === null ? null : readInternationalPhone(phone, country);
}

function isMissingKeys(entries: Entries, keys: readonly LeadKey[]) {
  const owners = entries.findByStrongKey(keys);
  return (
    owners.length > 1 ||
    (owners.length === 1 && keys.some((key) => entries.findByStrongKey([key]).length === 0))
  );
}

export async function blockKnownPeople(
  transaction: Transaction,
  { workspaceId, rows, people }: KnownLeads,
): Promise<void> {
  if (!(await hasDoNotContact(transaction, workspaceId))) {
    return;
  }
  const strongKeys = Map.groupBy(
    await listStrongKeys(transaction, [...new Set(people.values())]),
    ({ personId }) => personId,
  );
  const known = rows.map((row) => {
    const personId = people.get(row.rowId) ?? '';
    const ofPerson = (strongKeys.get(personId) ?? []).map(({ kind, key }) => ({ kind, key }));
    return { row, personId, ofPerson, allKeys: [...row.keys, ...ofPerson] };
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
  const keysByPerson = new Map(blocked.map(({ personId, ofPerson }) => [personId, ofPerson]));
  for (const keys of keysByPerson.values()) {
    if (isMissingKeys(entries, keys)) {
      await addToDoNotContact(transaction, { workspaceId, leadKeys: keys });
    }
  }
  const phones = Map.groupBy(
    await listPhonesOfPeople(transaction, [...keysByPerson.keys()]),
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
