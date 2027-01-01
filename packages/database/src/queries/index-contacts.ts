import { unknownOrigin } from '@swift-wing/shared';
import type { DetailOrigins } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { leadChanges, leads, sheetRows } from '../schema/index.ts';
import type { Contact } from './contact-hash.ts';
import { findFoundContacts, markFoundContacts } from './found-contacts.ts';
import type { FoundContact, KnownContact } from './found-contacts.ts';
import { readInternationalPhone } from './international-phone.ts';
import type { LeadTexts } from './read-lead-values.ts';

export type IndexedLead = {
  rowId: string;
  addedAt: number;
  phoneKey: number | undefined;
  lead: LeadTexts;
  origins: DetailOrigins;
};

type WithPhone = IndexedLead & { contact: Contact; international: string | null };
type RememberedLeads = { workspaceId: string; rows: readonly IndexedLead[] };

const comparedDigits = 7;

function listPhones(rows: readonly IndexedLead[]): WithPhone[] {
  return rows.flatMap((row) => {
    const { phone: value, country } = row.lead;
    return value === null
      ? []
      : [
          {
            ...row,
            contact: { kind: 'phone', value, country },
            international: readInternationalPhone(value, country),
          },
        ];
  });
}

async function findByPhone(
  transaction: Transaction,
  workspaceId: string,
  phones: readonly WithPhone[],
) {
  const asWritten = phones.map(({ contact }) => ({ ...contact, country: null }));
  const inFull = phones.map(({ contact, international }) => ({
    ...contact,
    value: international ?? '',
  }));
  const found = await findFoundContacts(transaction, workspaceId, [...inFull, ...asWritten]);
  return phones.map((phone, index) => ({
    phone,
    inFull: found[index],
    asWritten: found[phones.length + index],
  }));
}

type KnownPhone = Awaited<ReturnType<typeof findByPhone>>[number];

function readFoundAt(source: string, asWritten: KnownContact | undefined) {
  if (asWritten !== undefined) {
    return asWritten.foundAt;
  }
  return source === unknownOrigin ? undefined : null;
}

function readMissing({ phone, inFull, asWritten }: KnownPhone): FoundContact[] {
  const source = phone.origins.phone;
  const isKnown = (phone.international === null ? asWritten : inFull) !== undefined;
  return source === undefined || isKnown
    ? []
    : [{ ...phone.contact, source, foundAt: readFoundAt(source, asWritten) }];
}

function wasFoundBefore({ foundAt }: KnownContact, { addedAt }: IndexedLead) {
  return foundAt === null || foundAt.getTime() < addedAt;
}

async function askForSamePhones(
  transaction: Transaction,
  workspaceId: string,
  contacts: readonly FoundContact[],
) {
  const endings = contacts.flatMap(({ value, country }) => {
    const phone = readInternationalPhone(value, country);
    return phone === null ? [] : [phone.slice(-comparedDigits)];
  });
  const digits = sql`regexp_replace(
    translate(${leads.phone}, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'
  )`;
  await transaction.execute(sql`
    insert into ${leadChanges} (sheet_id, row_id)
    select ${leads.sheetId}, ${leads.rowId} from ${leads}
    where ${leads.workspaceId} = ${workspaceId}::uuid
      and ${leads.phone} is not null
      and not ${leads.origins} ? 'phone'
      and right(${digits}, ${comparedDigits}) = any(${sql.param(endings)}::text[])
  `);
}

async function saveOrigins(
  transaction: Transaction,
  known: readonly (IndexedLead & { source: string })[],
) {
  const sent = JSON.stringify(
    known.map(({ rowId, phoneKey, lead: { phone }, source }) => ({
      rowId,
      phoneKey,
      phone,
      source,
    })),
  );
  await transaction.execute(sql`
    update ${sheetRows}
    set origins = ${sheetRows.origins} || jsonb_build_object(sent."phoneKey"::text, sent.source),
      updated_at = clock_timestamp()
    from jsonb_to_recordset(${sent}::jsonb) as sent(
      "rowId" uuid, "phoneKey" integer, phone text, source text
    )
    where ${sheetRows.id} = sent."rowId"
      and strpos(${sheetRows.values} ->> sent."phoneKey"::text, sent.phone) > 0
  `);
}

export async function rememberPhones(
  transaction: Transaction,
  { workspaceId, rows }: RememberedLeads,
): Promise<ReadonlyMap<string, string>> {
  const written = listPhones(rows);
  const first = await findByPhone(transaction, workspaceId, written);
  const missing = first.flatMap(readMissing);
  await markFoundContacts(transaction, workspaceId, missing);
  const old = missing.filter(({ foundAt }) => foundAt === null);
  if (old.length > 0) {
    await askForSamePhones(transaction, workspaceId, old);
  }
  const phones = missing.length > 0 ? await findByPhone(transaction, workspaceId, written) : first;
  const adopted = phones.flatMap(({ phone, inFull, asWritten }) => {
    const known = inFull ?? asWritten;
    return phone.origins.phone === undefined && known && wasFoundBefore(known, phone)
      ? [{ ...phone, source: known.source }]
      : [];
  });
  if (adopted.length > 0) {
    await saveOrigins(transaction, adopted);
  }
  return new Map(adopted.map(({ rowId, source }) => [rowId, source]));
}

export async function rememberCheckedEmails(
  transaction: Transaction,
  { workspaceId, rows, emails }: RememberedLeads & { emails: readonly string[] },
): Promise<void> {
  const checked = new Set(emails);
  const contacts = rows.flatMap(
    ({ lead: { work_email: value }, origins: { work_email: source } }) =>
      value !== null && source !== undefined && checked.has(value.toLowerCase())
        ? [{ kind: 'email' as const, value, source }]
        : [],
  );
  await markFoundContacts(transaction, workspaceId, contacts);
}
