import { createLeadKeyIndex, leadKeys, maximumListLeads, readDomain } from '@swift-wing/shared';
import type { LeadKey, LeadValues } from '@swift-wing/shared';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheetRows } from '../schema/index.ts';
import { appendRows, countRows } from './append-rows.ts';
import { recordEvents } from './events.ts';
import { readFoundOrigins } from './found-contacts.ts';
import { ensureFieldColumns, listColumns, readFieldKeys } from './list-columns.ts';
import type { FieldKeys } from './list-columns.ts';
import { readLeadValues } from './read-lead-values.ts';
import type { LeadTexts } from './read-lead-values.ts';

export type SignalPerson = { name: string | null; email: string | null };
export type SignalCompany = { domain: string; name: string };
export type SignalLead = { company: SignalCompany | null; person: SignalPerson | null };
export type CompanyLead = SignalLead & { company: SignalCompany };
export type ListedLead = { rowId: string; keys: LeadKey[]; company: string | null };

type Place = { workspaceId: string; sheetId: string };
type Candidate = ListedLead & { texts: LeadTexts };

const newLeadFields = ['name', 'company', 'company_domain', 'work_email'] as const;

function mentions(key: number | undefined, text: string) {
  if (key === undefined) {
    return undefined;
  }
  const value = sql`${sheetRows.values} ->> ${String(key)}`;
  const mayBeEncoded = text.includes('xn--')
    ? sql`octet_length(${value}) > length(${value})`
    : undefined;
  return or(sql`strpos(lower(${value}), ${text}) > 0`, mayBeEncoded);
}

async function listCandidates(
  transaction: Transaction,
  { sheetId, fieldKeys }: { sheetId: string; fieldKeys: FieldKeys },
  { company, person }: SignalLead,
): Promise<Candidate[]> {
  const email = person?.email ?? null;
  const emailKey = fieldKeys.get('work_email');
  const isMentioned = or(
    company === null ? undefined : mentions(fieldKeys.get('company_domain'), company.domain),
    company === null ? undefined : mentions(emailKey, `@${company.domain}`),
    email === null ? undefined : mentions(emailKey, email.toLowerCase()),
  );
  if (isMentioned === undefined) {
    return [];
  }
  const rows = await transaction
    .select({ rowId: sheetRows.id, values: sheetRows.values })
    .from(sheetRows)
    .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt), isMentioned))
    .orderBy(asc(sheetRows.position), asc(sheetRows.id));
  return rows.map(({ rowId, values }) => {
    const texts = readLeadValues(values, fieldKeys);
    return { rowId, texts, keys: leadKeys(texts), company: texts.company };
  });
}

function readCompanyName(company: SignalLead['company']) {
  return company === null || company.name === '' ? null : company.name;
}

function toLeadValues({ company, person }: SignalLead): LeadValues {
  return {
    name: person?.name ?? null,
    work_email: person?.email ?? null,
    company: readCompanyName(company),
    company_domain: company?.domain ?? null,
  };
}

export function listSignalKeys(lead: SignalLead): LeadKey[] {
  const domain = lead.company?.domain ?? null;
  return [...leadKeys(toLeadValues(lead)), ...leadKeys({ company_domain: domain })].filter(
    ({ kind, key }, index, keys) =>
      keys.findIndex((other) => other.kind === kind && other.key === key) === index,
  );
}

function isCompanyRow({ keys }: Candidate, domain: string | undefined) {
  return keys.some(({ kind, key }) => kind === 'company_domain' && key === domain);
}

function findPersonRow(candidates: readonly Candidate[], lead: SignalLead) {
  const rows = createLeadKeyIndex<Candidate>();
  for (const candidate of candidates) {
    rows.add(candidate, candidate.keys);
  }
  return rows.find(leadKeys(toLeadValues(lead)));
}

function worksAt({ texts }: Candidate, domain: string | undefined) {
  if (domain === undefined) {
    return false;
  }
  const email = texts.work_email?.trim().toLowerCase() ?? '';
  return readDomain(texts.company_domain ?? '') === domain || email.endsWith(`@${domain}`);
}

export async function findSignalLead(
  transaction: Transaction,
  { sheetId, lead, anyone }: { sheetId: string; lead: SignalLead; anyone: boolean },
): Promise<ListedLead | undefined> {
  const domain = lead.company?.domain;
  const fieldKeys = readFieldKeys(await listColumns(transaction, sheetId));
  const candidates = await listCandidates(transaction, { sheetId, fieldKeys }, lead);
  const isPersonKnown = (lead.person?.email ?? null) !== null;
  return (
    (isPersonKnown
      ? findPersonRow(candidates, lead)
      : candidates.find((candidate) => isCompanyRow(candidate, domain))) ??
    (anyone ? candidates.find((candidate) => worksAt(candidate, domain)) : undefined)
  );
}

export async function addSignalLead(
  transaction: Transaction,
  { workspaceId, sheetId }: Place,
  {
    lead,
    isHeld,
    isConfirmed = false,
  }: { lead: SignalLead; isHeld: boolean; isConfirmed?: boolean },
): Promise<string | undefined> {
  if ((await countRows(transaction, sheetId)) >= maximumListLeads) {
    return undefined;
  }
  const { company } = lead;
  const values = { ...toLeadValues(lead), company: readCompanyName(company) ?? company?.domain };
  const fields = newLeadFields.filter(
    (field) => field === 'company' || (values[field] ?? '') !== '',
  );
  const columns = await ensureFieldColumns(transaction, sheetId, fields);
  const cells = columns.map(({ field }) => fields.find((name) => name === field));
  const rows = [cells.map((field) => (field === undefined ? '' : (values[field] ?? '')))];
  const origins = isConfirmed
    ? 'own'
    : await readFoundOrigins(transaction, { workspaceId, columns, rows });
  const [rowId] = await appendRows(transaction, sheetId, { columns, rows, origins });
  if (rowId !== undefined && !isHeld) {
    await recordEvents(transaction, [
      { kind: 'lead_joined_list', workspaceId, sheetId, rowIds: [rowId] },
    ]);
  }
  return rowId;
}
