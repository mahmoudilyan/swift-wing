import { decideHold, isOwnDomain, signalWatches } from '@swift-wing/shared';
import type { SignalFacts, SignalHoldReason, SignalSource } from '@swift-wing/shared';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  leads,
  liveListLeads,
  sheetRows,
  sheets,
  signalHits,
  sites,
  trackedSignals,
} from '../schema/index.ts';
import { isDoNotContact } from './do-not-contact.ts';
import { recordEvents } from './events.ts';
import { forgetFoundContact } from './found-contacts.ts';
import { isOneOf } from './id-lists.ts';
import { lockList } from './lock-list.ts';
import { addSignalLead, findSignalLead, listSignalKeys } from './signal-leads.ts';
import type { ListedLead, SignalLead } from './signal-leads.ts';
import { findPaymentHold, lockSignalCredits, paySignal } from './signal-money.ts';

export type NewHit = SignalLead & {
  workspaceId: string;
  signalId: string;
  dedupeKey: string;
  happenedAt: Date;
  countedUntil?: Date;
  isCustomer?: boolean;
  facts: SignalFacts;
  source: SignalSource;
  at: Date;
};

export type RecordedHit =
  | { status: 'signal_off' | 'too_early' | 'repeated' | 'list_deleted' | 'not_in_list' }
  | {
      status: 'recorded';
      hitId: string;
      eventId: string | null;
      holdReason: SignalHoldReason | null;
    };

export type LockedSignal = NonNullable<Awaited<ReturnType<typeof lockSignal>>>;
type Signal = LockedSignal;
type Hold = { reason: SignalHoldReason | null; rowId: string | null };

const isTracking = and(isNotNull(trackedSignals.enabledSince), isNull(trackedSignals.deletedAt));

export async function lockSignal(
  transaction: Transaction,
  { workspaceId, signalId }: Pick<NewHit, 'signalId' | 'workspaceId'>,
) {
  const [signal] = await transaction
    .select()
    .from(trackedSignals)
    .where(
      and(eq(trackedSignals.id, signalId), eq(trackedSignals.workspaceId, workspaceId), isTracking),
    )
    .for('no key update');
  return signal;
}

export async function lockSignalsInOrder(
  transaction: Transaction,
  { signalIds, at }: { signalIds: readonly string[]; at: Date },
) {
  const signals = await transaction
    .select()
    .from(trackedSignals)
    .where(and(isOneOf(trackedSignals.id, signalIds), isTracking))
    .orderBy(asc(trackedSignals.id))
    .for('no key update');
  await transaction
    .select({ id: sheets.id })
    .from(sheets)
    .where(
      isOneOf(
        sheets.id,
        signals.map(({ sheetId }) => sheetId),
      ),
    )
    .orderBy(asc(sheets.id))
    .for('no key update');
  await lockSignalCredits(transaction, { signals, at });
  return signals;
}

async function isRepeated(transaction: Transaction, { signalId, dedupeKey }: NewHit) {
  const found = await transaction
    .select({ id: signalHits.id })
    .from(signalHits)
    .where(and(eq(signalHits.signalId, signalId), eq(signalHits.dedupeKey, dedupeKey)));
  return found.length > 0;
}

async function isOwnCompany(transaction: Transaction, workspaceId: string, domain: string) {
  const own = await transaction
    .select({ domain: sites.domain })
    .from(sites)
    .where(and(eq(sites.workspaceId, workspaceId), isNull(sites.deletedAt)));
  return isOwnDomain(
    domain,
    own.map((site) => site.domain),
  );
}

type ChosenLists = { workspaceId: string; sheetIds: readonly string[] };
const emailDomain = sql<string | null>`lower(split_part(${leads.workEmail}, '@', 2))`;

async function listLeftOut(
  database: Pick<Database, 'selectDistinct'>,
  { workspaceId, sheetIds, which }: ChosenLists & { which: SQL | undefined },
) {
  const chosen = and(isOneOf(sheets.id, sheetIds), isNull(sheets.deletedAt));
  const isWanted = and(eq(leads.workspaceId, workspaceId), which);
  const columns = { domain: leads.companyDomain, emailDomain };
  const direct = await database
    .selectDistinct(columns)
    .from(leads)
    .innerJoin(sheets, and(eq(sheets.id, leads.sheetId), chosen))
    .innerJoin(sheetRows, and(eq(sheetRows.id, leads.rowId), isNull(sheetRows.deletedAt)))
    .where(isWanted);
  const live = await database
    .selectDistinct(columns)
    .from(leads)
    .innerJoin(liveListLeads, eq(liveListLeads.personId, leads.personId))
    .innerJoin(sheets, and(eq(sheets.id, liveListLeads.sheetId), chosen))
    .where(isWanted);
  return [...direct, ...live];
}

export async function listLeftOutDomains(
  database: Pick<Database, 'selectDistinct'>,
  { domains, ...lists }: ChosenLists & { domains: readonly string[] },
): Promise<Set<string>> {
  if (lists.sheetIds.length === 0 || domains.length === 0) {
    return new Set();
  }
  const which = or(inArray(leads.companyDomain, [...domains]), inArray(emailDomain, [...domains]));
  const found = await listLeftOut(database, { ...lists, which });
  return new Set(found.flatMap((lead) => [lead.domain ?? '', lead.emailDomain ?? '']));
}

async function isLeftOut(
  transaction: Transaction,
  { company, person, ...lists }: ChosenLists & SignalLead,
) {
  if (company !== null) {
    const domains = [company.domain];
    return (await listLeftOutDomains(transaction, { ...lists, domains })).has(company.domain);
  }
  const which = eq(sql`lower(${leads.workEmail})`, (person?.email ?? '').toLowerCase());
  return (await listLeftOut(transaction, { ...lists, which })).length > 0;
}

function isSameLead({ company, person }: SignalLead) {
  return company === null
    ? and(isNull(signalHits.companyDomain), eq(signalHits.personEmail, person?.email ?? ''))
    : eq(signalHits.companyDomain, company.domain);
}

function isSameChange({ facts }: NewHit) {
  return facts.kind === 'meeting'
    ? sql`${signalHits.facts} ->> 'change' = ${facts.change}`
    : undefined;
}

async function findLastActedAt(transaction: Transaction, hit: NewHit) {
  const [last] = await transaction
    .select({ at: signalHits.createdAt })
    .from(signalHits)
    .where(
      and(
        eq(signalHits.signalId, hit.signalId),
        isSameLead(hit),
        isSameChange(hit),
        isNull(signalHits.holdReason),
      ),
    )
    .orderBy(desc(signalHits.createdAt))
    .limit(1);
  return last?.at ?? null;
}

export function countActedToday(transaction: Pick<Database, '$count'>, signalId: string, at: Date) {
  const dayStart = new Date(at);
  dayStart.setUTCHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);
  return transaction.$count(
    signalHits,
    and(
      eq(signalHits.signalId, signalId),
      isNull(signalHits.holdReason),
      gte(signalHits.createdAt, dayStart),
      lt(signalHits.createdAt, dayEnd),
    ),
  );
}

async function findHold(
  transaction: Transaction,
  signal: Signal,
  { hit, listed }: { hit: NewHit; listed: ListedLead | undefined },
) {
  const { at, company, person, workspaceId } = hit;
  const request = { workspaceId, leadKeys: [...listSignalKeys(hit), ...(listed?.keys ?? [])] };
  const leaveOut = { workspaceId, sheetIds: signal.leaveOutSheetIds, company, person };
  const reason = decideHold(
    {
      isOwnCompany:
        company !== null && (await isOwnCompany(transaction, workspaceId, company.domain)),
      isDoNotContact: await isDoNotContact(transaction, request),
      isLeftOut: await isLeftOut(transaction, leaveOut),
      isCustomer: signal.leaveOutCustomers ? (hit.isCustomer ?? null) : false,
      lastActedAt: await findLastActedAt(transaction, hit),
      actedToday: await countActedToday(transaction, signal.id, at),
      happenedAt: at,
    },
    signal,
  );
  return reason ?? (await findPaymentHold(transaction, signal, at));
}

const neverAdded: readonly (SignalHoldReason | null)[] = [
  'own_company',
  'do_not_contact',
  'left_out',
  'customer',
  'waiting_for_hubspot',
];

function isConfirmed({ facts, source }: NewHit) {
  return (
    (facts.kind === 'form_sent' && source === 'form') ||
    (facts.kind === 'meeting' && facts.change === 'booked')
  );
}

async function placeLead(
  transaction: Transaction,
  signal: Signal,
  { hit, listed }: { hit: NewHit; listed: ListedLead | undefined },
): Promise<Hold> {
  const reason = await findHold(transaction, signal, { hit, listed });
  if (listed !== undefined || neverAdded.includes(reason)) {
    return { reason, rowId: listed?.rowId ?? null };
  }
  const rowId = await addSignalLead(transaction, signal, {
    lead: hit,
    isHeld: reason !== null,
    isConfirmed: isConfirmed(hit),
  });
  return { reason: reason ?? (rowId === undefined ? 'list_full' : null), rowId: rowId ?? null };
}

async function announce(
  transaction: Transaction,
  { workspaceId, signalId }: NewHit,
  { reason, rowId, sheetId }: Hold & { sheetId: string },
) {
  if (reason !== null || rowId === null) {
    return null;
  }
  const [eventId = null] = await recordEvents(transaction, [
    { kind: 'signal_happened', workspaceId, sheetId, rowIds: [rowId], signalId },
  ]);
  return eventId;
}

function describeCompany(company: SignalLead['company'], listed: ListedLead | undefined) {
  return company === null
    ? { companyName: '', companyDomain: null }
    : { companyName: company.name || (listed?.company ?? ''), companyDomain: company.domain };
}

function describePerson(person: SignalLead['person']) {
  return { personName: person?.name ?? null, personEmail: person?.email ?? null };
}

async function settleHit(
  transaction: Transaction,
  signal: Signal,
  { hit, hold }: { hit: NewHit; hold: Hold },
) {
  const { at } = hit;
  const { reason: holdReason, rowId } = hold;
  const { sheetId } = signal;
  return {
    eventId: await announce(transaction, hit, { ...hold, sheetId }),
    holdReason,
    waitingSince: holdReason === 'waiting_for_hubspot' ? at : null,
    askAgainAt: null,
    creditMicros: holdReason === null ? await paySignal(transaction, signal, at) : 0,
    sheetId: rowId === null ? null : sheetId,
    rowId,
    createdAt: at,
  };
}

async function saveHit(
  transaction: Transaction,
  signal: Signal,
  { hit, listed, hold }: { hit: NewHit; listed: ListedLead | undefined; hold: Hold },
): Promise<RecordedHit> {
  const { company, countedUntil, dedupeKey, facts, happenedAt, person, source } = hit;
  const { signalId, workspaceId } = hit;
  const settled = await settleHit(transaction, signal, { hit, hold });
  const [saved] = await transaction
    .insert(signalHits)
    .values({
      ...{ dedupeKey, facts, happenedAt, signalId, source, workspaceId },
      ...describePerson(person),
      countedUntil: countedUntil ?? null,
      ...describeCompany(company, listed),
      ...settled,
    })
    .returning({ id: signalHits.id });
  if (saved === undefined) {
    throw new Error('The signal was not saved');
  }
  const { eventId, holdReason } = settled;
  return { status: 'recorded', hitId: saved.id, eventId, holdReason };
}

async function findPlace(transaction: Transaction, signal: Signal, hit: NewHit) {
  const { sheetId } = signal;
  if ((await lockList(transaction, { workspaceId: hit.workspaceId, sheetId })) === undefined) {
    return { status: 'list_deleted' } as const;
  }
  const isWatchedList = signalWatches[signal.kind] === 'list';
  const listed = await findSignalLead(transaction, { sheetId, lead: hit, anyone: isWatchedList });
  return isWatchedList && listed === undefined
    ? ({ status: 'not_in_list' } as const)
    : ({ status: 'found', listed } as const);
}

export async function decideAgain(
  transaction: Transaction,
  signal: LockedSignal,
  hit: NewHit,
): Promise<Awaited<ReturnType<typeof settleHit>> | undefined> {
  const place = await findPlace(transaction, signal, hit);
  if (place.status !== 'found') {
    return undefined;
  }
  const hold = await placeLead(transaction, signal, { hit, listed: place.listed });
  return settleHit(transaction, signal, { hit, hold });
}

export async function recordHit(transaction: Transaction, hit: NewHit): Promise<RecordedHit> {
  const signal = await lockSignal(transaction, hit);
  if (signal?.enabledSince == null) {
    return { status: 'signal_off' };
  }
  if (hit.happenedAt < signal.enabledSince) {
    return { status: 'too_early' };
  }
  if (await isRepeated(transaction, hit)) {
    return { status: 'repeated' };
  }
  const email = hit.person?.email ?? null;
  if (email !== null && isConfirmed(hit)) {
    await forgetFoundContact(transaction, hit.workspaceId, [email]);
  }
  const place = await findPlace(transaction, signal, hit);
  if (place.status !== 'found') {
    return place;
  }
  const { listed } = place;
  const hold = await placeLead(transaction, signal, { hit, listed });
  return saveHit(transaction, signal, { hit, listed, hold });
}
