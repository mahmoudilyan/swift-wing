import { createLeadKeyIndex } from '@swift-wing/shared';
import type { LeadKey } from '@swift-wing/shared';
import { and, eq, exists, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Transaction } from '../create-database.ts';
import { leads, liveListLeads, people, personKeys, sheetRows } from '../schema/index.ts';
import { recordEvents } from './events.ts';
import { isOneOf } from './id-lists.ts';
import { listPeopleKeys } from './known-people.ts';

export type KeyedLead = { rowId: string; keys: readonly LeadKey[] };

type Person = { id: string | null };

function compareAge(left: Person, right: Person) {
  if (left.id === null || right.id === null) {
    return Number(left.id === null) - Number(right.id === null);
  }
  return left.id < right.id ? -1 : 1;
}

async function loadPeople(transaction: Transaction, workspaceId: string, keys: LeadKey[]) {
  const index = createLeadKeyIndex<Person>();
  const peopleById = new Map<string, Person>();
  for (const { personId, ...key } of await listPeopleKeys(transaction, { workspaceId, keys })) {
    const person = peopleById.get(personId) ?? { id: personId };
    peopleById.set(personId, person);
    index.add(person, [key]);
  }
  return index;
}

function matchPeople(
  known: Awaited<ReturnType<typeof loadPeople>>,
  keyedLeads: readonly KeyedLead[],
) {
  const personByRow = new Map<string, Person>();
  const mergedInto = new Map<Person, Person>();

  function findPerson(keys: readonly LeadKey[]) {
    const [oldest, ...others] = known.findByStrongKey(keys).toSorted(compareAge);
    if (oldest === undefined) {
      return known.find(keys) ?? { id: null };
    }
    for (const other of others) {
      known.merge(other, oldest);
      mergedInto.set(other, oldest);
    }
    return oldest;
  }

  function findSurvivor(person: Person): Person {
    const into = mergedInto.get(person);
    return into === undefined ? person : findSurvivor(into);
  }

  for (const { rowId, keys } of keyedLeads) {
    const person = findPerson(keys);
    known.add(person, keys);
    personByRow.set(rowId, person);
  }
  return {
    personOf: (rowId: string) => {
      const person = personByRow.get(rowId);
      return person === undefined ? undefined : findSurvivor(person);
    },
    merges: [...mergedInto.keys()].map((from) => ({ from, into: findSurvivor(from) })),
  };
}

async function leaveSharedLists(
  transaction: Transaction,
  { workspaceId, from, into }: { workspaceId: string; from: string; into: string },
) {
  const other = alias(liveListLeads, 'other');
  const repeated = await transaction
    .delete(liveListLeads)
    .where(
      and(
        eq(liveListLeads.personId, from),
        exists(
          transaction
            .select({ rowId: other.rowId })
            .from(other)
            .where(and(eq(other.sheetId, liveListLeads.sheetId), eq(other.personId, into))),
        ),
      ),
    )
    .returning({ rowId: liveListLeads.rowId, sheetId: liveListLeads.sheetId });
  if (repeated.length === 0) {
    return;
  }
  await transaction
    .update(sheetRows)
    .set({ deletedAt: sql`clock_timestamp()` })
    .where(
      and(
        isOneOf(
          sheetRows.id,
          repeated.map(({ rowId }) => rowId),
        ),
        isNull(sheetRows.deletedAt),
      ),
    );
  await recordEvents(
    transaction,
    repeated.map(({ rowId, sheetId }) => ({
      kind: 'lead_left_list' as const,
      workspaceId,
      sheetId,
      rowIds: [rowId],
    })),
  );
}

async function mergePerson(
  transaction: Transaction,
  merge: { workspaceId: string; from: string; into: string },
) {
  const { from, into } = merge;
  await leaveSharedLists(transaction, merge);
  await transaction.update(leads).set({ personId: into }).where(eq(leads.personId, from));
  await transaction
    .update(liveListLeads)
    .set({ personId: into })
    .where(eq(liveListLeads.personId, from));
  await transaction.update(personKeys).set({ personId: into }).where(eq(personKeys.personId, from));
  await transaction.delete(people).where(eq(people.id, from));
}

async function createPeople(
  transaction: Transaction,
  workspaceId: string,
  newPeople: readonly Person[],
) {
  if (newPeople.length === 0) {
    return;
  }
  const created = await transaction
    .insert(people)
    .select(
      transaction
        .select({
          id: sql`uuidv7()`.as('id'),
          workspaceId: sql`${workspaceId}::uuid`.as('workspace_id'),
          createdAt: sql`now()`.as('created_at'),
        })
        .from(sql`generate_series(1, ${newPeople.length}::integer)`),
    )
    .returning({ id: people.id });
  for (const [index, { id }] of created.entries()) {
    const person = newPeople[index];
    if (person !== undefined) {
      person.id = id;
    }
  }
}

function requireId({ id }: Person) {
  if (id === null) {
    throw new Error('The person was not created');
  }
  return id;
}

async function saveKeys(
  transaction: Transaction,
  workspaceId: string,
  keys: readonly (LeadKey & { personId: string })[],
) {
  const sent = sql`jsonb_to_recordset(${JSON.stringify(keys)}::jsonb) as sent(
    "kind" person_key_kind, "key" text, "personId" uuid
  )`;
  await transaction
    .insert(personKeys)
    .select(
      transaction
        .select({
          workspaceId: sql`${workspaceId}::uuid`.as('workspace_id'),
          kind: sql`sent."kind"`.as('kind'),
          key: sql`sent."key"`.as('key'),
          personId: sql`sent."personId"`.as('person_id'),
        })
        .from(sent),
    )
    .onConflictDoNothing();
}

export async function resolvePeople(
  transaction: Transaction,
  { workspaceId, keyedLeads }: { workspaceId: string; keyedLeads: readonly KeyedLead[] },
): Promise<ReadonlyMap<string, string>> {
  const known = await loadPeople(
    transaction,
    workspaceId,
    keyedLeads.flatMap(({ keys }) => keys),
  );
  const { personOf, merges } = matchPeople(known, keyedLeads);
  const found = keyedLeads.map((lead) => ({
    ...lead,
    person: personOf(lead.rowId) ?? { id: null },
  }));
  await createPeople(transaction, workspaceId, [
    ...new Set(found.map(({ person }) => person).filter(({ id }) => id === null)),
  ]);
  for (const { from, into } of merges) {
    if (from.id !== null) {
      await mergePerson(transaction, { workspaceId, from: from.id, into: requireId(into) });
    }
  }
  const newKeys = found.flatMap(({ keys, person }) =>
    keys.map(({ kind, key }) => ({ kind, key, personId: requireId(person) })),
  );
  await saveKeys(transaction, workspaceId, newKeys);
  return new Map(found.map(({ rowId, person }) => [rowId, requireId(person)]));
}
