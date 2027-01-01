import { leadKeys, readCompanySize, readCountry, readDomain, readEmail } from '@swift-wing/shared';
import type { LeadField } from '@swift-wing/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { leads, sheetRows, sheets } from '../schema/index.ts';
import { listPhonesOfPeople } from './blocked-phones.ts';
import { addPhonesOfEntries, addToDoNotContact } from './do-not-contact.ts';
import {
  listOptedOutRows,
  listVerifiedEmails,
  markCheckedLeads,
  saveEmailChecks,
} from './email-checks.ts';
import { isOneOf } from './id-lists.ts';
import { rememberCheckedEmails, rememberPhones } from './index-contacts.ts';
import { readInternationalPhone } from './international-phone.ts';
import { listColumns, readFieldKeys } from './list-columns.ts';
import type { FieldKeys } from './list-columns.ts';
import { resolvePeople } from './people.ts';
import { readLeadOrigins, readLeadValues } from './read-lead-values.ts';
import type { LeadTexts } from './read-lead-values.ts';

type RowsRequest = { workspaceId: string; rowIds: readonly string[] };

export async function lockWorkspaceLeads(transaction: Transaction, workspaceId: string) {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`);
}

function describeLead(lead: LeadTexts) {
  const { name, company, industry, phone } = lead;
  const read = <Value>(value: string | null, reader: (text: string) => Value) =>
    value === null ? null : reader(value);
  return {
    name,
    company,
    industry,
    phone,
    jobTitle: lead.job_title,
    agreedToAdsOn: lead.agreed_to_ads_on,
    adsAgreement: lead.ads_agreement,
    linkedinUrl: lead.linkedin_url,
    companyDomain: read(lead.company_domain, (text) => readDomain(text) ?? text),
    country: read(lead.country, readCountry),
    companySize: read(lead.company_size, (text) => readCompanySize(text) ?? null),
    workEmail: read(lead.work_email, (text) => readEmail(text) ?? text),
  };
}

async function listIndexedRows(transaction: Transaction, { workspaceId, rowIds }: RowsRequest) {
  const rows = await transaction
    .select({
      id: sheetRows.id,
      sheetId: sheetRows.sheetId,
      values: sheetRows.values,
      origins: sheetRows.origins,
      addedAt: sql`extract(epoch from uuid_extract_timestamp(${sheetRows.leadId})) * 1000`.mapWith(
        Number,
      ),
    })
    .from(sheetRows)
    .innerJoin(sheets, eq(sheets.id, sheetRows.sheetId))
    .where(
      and(
        eq(sheets.workspaceId, workspaceId),
        isOneOf(sheetRows.id, rowIds),
        sql`${sheets.deletedAt} is null and not ${sheets.isLive} and ${sheetRows.deletedAt} is null`,
      ),
    )
    .orderBy(sheetRows.id);
  const keysBySheet = new Map<string, FieldKeys>();
  for (const sheetId of new Set(rows.map((row) => row.sheetId))) {
    keysBySheet.set(sheetId, readFieldKeys(await listColumns(transaction, sheetId)));
  }
  return rows.map(({ id, sheetId, values, origins, addedAt }) => {
    const fieldKeys: FieldKeys = keysBySheet.get(sheetId) ?? new Map<LeadField, number>();
    const lead = readLeadValues(values, fieldKeys);
    return {
      rowId: id,
      sheetId,
      addedAt,
      phoneKey: fieldKeys.get('phone'),
      lead,
      origins: readLeadOrigins(origins, lead, fieldKeys),
      keys: leadKeys(lead),
    };
  });
}

async function removeMissingRows(
  transaction: Transaction,
  { workspaceId, rowIds }: RowsRequest,
  indexed: ReadonlySet<string>,
) {
  const missing = rowIds.filter((rowId) => !indexed.has(rowId));
  if (missing.length > 0) {
    await transaction
      .delete(leads)
      .where(and(eq(leads.workspaceId, workspaceId), inArray(leads.rowId, missing)));
  }
}

type LeadRecord = Omit<typeof leads.$inferSelect, 'indexedAt'>;

async function saveRecords(transaction: Transaction, records: readonly LeadRecord[]) {
  const sent = sql`jsonb_to_recordset(${JSON.stringify(records)}::jsonb) as sent(
    "rowId" uuid, "sheetId" uuid, "workspaceId" uuid, "personId" uuid, "name" text,
    "company" text, "jobTitle" text, "companyDomain" text, "country" text, "industry" text,
    "companySize" integer, "linkedinUrl" text, "workEmail" text, "phone" text,
    "agreedToAdsOn" date, "adsAgreement" text,
    "origins" jsonb, "isEmailVerified" boolean
  )`;
  await transaction
    .insert(leads)
    .select(
      transaction
        .select({
          rowId: sql`sent."rowId"`.as('row_id'),
          sheetId: sql`sent."sheetId"`.as('sheet_id'),
          workspaceId: sql`sent."workspaceId"`.as('workspace_id'),
          personId: sql`sent."personId"`.as('person_id'),
          name: sql`sent."name"`.as('name'),
          company: sql`sent."company"`.as('company'),
          jobTitle: sql`sent."jobTitle"`.as('job_title'),
          companyDomain: sql`sent."companyDomain"`.as('company_domain'),
          country: sql`sent."country"`.as('country'),
          industry: sql`sent."industry"`.as('industry'),
          companySize: sql`sent."companySize"`.as('company_size'),
          linkedinUrl: sql`sent."linkedinUrl"`.as('linkedin_url'),
          workEmail: sql`sent."workEmail"`.as('work_email'),
          phone: sql`sent."phone"`.as('phone'),
          agreedToAdsOn: sql`sent."agreedToAdsOn"`.as('agreed_to_ads_on'),
          adsAgreement: sql`sent."adsAgreement"`.as('ads_agreement'),
          origins: sql`sent."origins"`.as('origins'),
          isEmailVerified: sql`sent."isEmailVerified"`.as('is_email_verified'),
          indexedAt: sql`now()`.as('indexed_at'),
        })
        .from(sent),
    )
    .onConflictDoUpdate({
      target: leads.rowId,
      set: {
        personId: sql`excluded.person_id`,
        name: sql`excluded.name`,
        company: sql`excluded.company`,
        jobTitle: sql`excluded.job_title`,
        companyDomain: sql`excluded.company_domain`,
        country: sql`excluded.country`,
        industry: sql`excluded.industry`,
        companySize: sql`excluded.company_size`,
        linkedinUrl: sql`excluded.linkedin_url`,
        workEmail: sql`excluded.work_email`,
        phone: sql`excluded.phone`,
        agreedToAdsOn: sql`excluded.agreed_to_ads_on`,
        adsAgreement: sql`excluded.ads_agreement`,
        origins: sql`excluded.origins`,
        isEmailVerified: sql`excluded.is_email_verified`,
        indexedAt: sql`now()`,
      },
    });
}

type IndexedRow = Awaited<ReturnType<typeof listIndexedRows>>[number];

async function rememberContacts(
  transaction: Transaction,
  { workspaceId, read, emails }: { workspaceId: string; read: IndexedRow[]; emails: string[] },
): Promise<IndexedRow[]> {
  await rememberCheckedEmails(transaction, { workspaceId, rows: read, emails });
  const phones = await rememberPhones(transaction, { workspaceId, rows: read });
  return read.map((row) => {
    const phone = phones.get(row.rowId);
    return phone === undefined ? row : { ...row, origins: { ...row.origins, phone } };
  });
}

type BlockRequest = {
  workspaceId: string;
  rows: readonly IndexedRow[];
  people: ReadonlyMap<string, string>;
};

async function blockOptedOut(transaction: Transaction, request: BlockRequest) {
  const { workspaceId, rows, people } = request;
  const rowIds = rows.map(({ rowId }) => rowId);
  const optedOut = new Set(await listOptedOutRows(transaction, { rowIds }));
  const leaving = rows.filter(({ rowId }) => optedOut.has(rowId));
  const personIds = leaving.flatMap(({ rowId }) => people.get(rowId) ?? []);
  const known = personIds.length === 0 ? [] : await listPhonesOfPeople(transaction, personIds);
  for (const { keys, rowId } of leaving) {
    const isSame = ({ personId }: { personId: string }) => personId === people.get(rowId);
    const phones = known.filter(isSame).map(({ phone }) => phone);
    await addToDoNotContact(transaction, { workspaceId, leadKeys: keys, phones });
  }
}

function addPhonesOfBlocked(transaction: Transaction, { workspaceId, rows }: BlockRequest) {
  const reachable = rows.flatMap(({ keys, lead: { phone, country } }) =>
    phone === null ? [] : [{ keys, phone: readInternationalPhone(phone, country) }],
  );
  return addPhonesOfEntries(transaction, { workspaceId, leads: reachable });
}

export async function indexRows(transaction: Transaction, request: RowsRequest): Promise<void> {
  const { workspaceId, rowIds } = request;
  const read = await listIndexedRows(transaction, request);
  await removeMissingRows(transaction, request, new Set(read.map(({ rowId }) => rowId)));
  if (read.length === 0) {
    return;
  }
  const checkedEmails = await saveEmailChecks(transaction, { workspaceId, rowIds });
  const rows = await rememberContacts(transaction, { workspaceId, read, emails: checkedEmails });
  const people = await resolvePeople(transaction, { workspaceId, keyedLeads: rows });
  const records = rows.flatMap(({ rowId, sheetId, lead, origins }) => {
    const personId = people.get(rowId);
    return personId === undefined
      ? []
      : [{ rowId, sheetId, workspaceId, personId, origins, ...describeLead(lead) }];
  });
  const verified = await listVerifiedEmails(transaction, {
    workspaceId,
    emails: records.flatMap(({ workEmail }) => (workEmail === null ? [] : [workEmail])),
  });
  await saveRecords(
    transaction,
    records.map((record) => ({
      ...record,
      isEmailVerified: record.workEmail !== null && verified.has(record.workEmail),
    })),
  );
  await markCheckedLeads(transaction, { workspaceId, emails: checkedEmails });
  await blockOptedOut(transaction, { workspaceId, rows, people });
  await addPhonesOfBlocked(transaction, { workspaceId, rows, people });
}
