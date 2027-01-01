import { randomUUID } from 'node:crypto';
import { connectAccount } from '@swift-wing/connections/testing';
import {
  changeTrackedSignal,
  createSite,
  createTrackedSignal,
  recordHit,
} from '@swift-wing/database';
import type { NewHit } from '@swift-wing/database';
import { findCompanyOfEmail, hubspotCompaniesScope } from '@swift-wing/shared';
import type { TrackedSignalInput } from '@swift-wing/shared';
import { beforeEach, expect, test } from 'vitest';
import { openAudiences } from '../../tests/open-audiences.ts';
import { importList } from '../../tests/open-lists.ts';
import { createSignalsActivities } from '../areas/signals-activities.ts';

const audiences = await openAudiences();
const { access, clock, createWorkspace, database, fake, log, openArea, query } = audiences;
const minute = 60_000;
const contactsPath = /contacts\/batch\/read$/;

beforeEach(() => {
  fake.companies.length = 0;
  fake.contacts.clear();
  fake.contactLinks.length = 0;
  fake.refusedHubspotKeys.length = 0;
  fake.clearInterruptions();
  fake.changeSignIn('hubspot', { withheldScopes: [] });
});

async function askHubspot() {
  const { maintenance = {} } = createSignalsActivities(openArea().context);
  await maintenance['leaveOutCustomers']?.();
}

function connect(workspaceId: string) {
  return connectAccount({ database, access, workspaceId, platform: 'hubspot' });
}

function signOut({ connectionId }: { connectionId: string }) {
  return query(
    `update connections set status = 'signed_out', signed_out_at = now() where id = $1`,
    [connectionId],
  );
}

async function openPlace() {
  const workspaceId = await createWorkspace();
  const connectionId = await connect(workspaceId);
  const owner = { workspaceId, userId: 'user_1' };
  const sheetId = await importList(database, { workspaceId, fields: ['name'], rows: [] });
  const site = await createSite(database, { ...owner, domain: 'acme.example', consent: 'always' });
  const siteId = site.status === 'created' ? site.siteId : '';
  return { connectionId, sheetId, siteId, workspaceId };
}

async function openSignal(place?: Awaited<ReturnType<typeof openPlace>>) {
  const { connectionId, sheetId, siteId, workspaceId } = place ?? (await openPlace());
  const owner = { workspaceId, userId: 'user_1' };
  const signalId = randomUUID();
  const rules: Omit<TrackedSignalInput, 'leaveOutCustomers'> = {
    ...{ name: 'Contact form', sheetId, restDays: 0, mostPerDay: 500, monthlyLimitMicros: null },
    ...{ leaveOutSheetIds: [], actions: [] },
    settings: { kind: 'form_sent', siteId, pathContains: '' },
  };
  const created = await createTrackedSignal(database, {
    ...{ ...owner, findProblems: () => [] },
    signal: { ...rules, requestId: signalId, leaveOutCustomers: true },
  });
  expect(created.status).toBe('created');
  return {
    ...{ connectionId, signalId, workspaceId },
    stopAsking: () =>
      changeTrackedSignal(database, {
        ...{ ...owner, signalId, findProblems: () => [] },
        signal: { ...rules, leaveOutCustomers: false },
      }),
    async receive(...emails: string[]) {
      const at = new Date(access.now().getTime() + minute);
      for (const email of emails) {
        const domain = findCompanyOfEmail(email);
        const hit: NewHit = {
          ...{ workspaceId, signalId, at, happenedAt: at, dedupeKey: email, source: 'calendly' },
          company: domain === null ? null : { domain, name: '' },
          person: { name: null, email },
          facts: {
            ...{ kind: 'meeting', change: 'booked', meetingType: 'Intro call' },
            startsAt: at.toISOString(),
          },
        };
        await database.transaction((transaction) => recordHit(transaction, hit));
      }
      fake.requests.length = 0;
    },
    async listReasons() {
      const hits = await query<{ email: string; reason: string }>(
        `select person_email as email, coalesce(hold_reason::text, 'acted') as reason
         from signal_hits where signal_id = $1`,
        [signalId],
      );
      return new Map(hits.map(({ email, reason }) => [email, reason]));
    },
  };
}

function addContact(email: string, lifecyclestage: string) {
  fake.contacts.set(email, { email, lifecyclestage });
}

test('holds customers back, and acts on everybody else', async () => {
  const signal = await openSignal();
  await signal.receive(
    ...['ada@engines.example', 'bea@pumps.example', 'cy@valves.example'],
    ...['dee@fans.example', 'eve@gmail.com'],
  );
  expect(new Set((await signal.listReasons()).values())).toEqual(new Set(['waiting_for_hubspot']));
  addContact('ada@engines.example', 'customer');
  addContact('bea@pumps.example', 'lead');
  addContact('cy@valves.example', 'lead');
  fake.companies.push(
    { domain: 'pumps-group.example', stage: 'customer' },
    { domain: 'fans.example', stage: 'customer' },
    { domain: 'gmail.com', stage: 'customer' },
  );
  fake.contactLinks.push({ email: 'bea@pumps.example', domain: 'pumps-group.example' });
  audiences.signalWithStart.mockClear();

  await Promise.all([askHubspot(), askHubspot()]);

  expect(Object.fromEntries(await signal.listReasons())).toEqual({
    'ada@engines.example': 'customer',
    'bea@pumps.example': 'customer',
    'cy@valves.example': 'acted',
    'dee@fans.example': 'customer',
    'eve@gmail.com': 'acted',
  });
  expect(audiences.signalWithStart).toHaveBeenCalled();
  expect(fake.requests.every(({ path }) => /\/(read|search)$/.test(path))).toBe(true);

  fake.requests.length = 0;
  await askHubspot();
  expect(fake.requests).toEqual([]);
});

test('asks about many hits in few questions', async () => {
  const signal = await openSignal();
  await signal.receive(...Array.from({ length: 130 }, (_, index) => `${index}@pumps.example`));
  await askHubspot();
  const reasons = await signal.listReasons();
  expect(reasons.size).toBe(130);
  expect(new Set(reasons.values())).toEqual(new Set(['acted']));
  expect(fake.requests.filter(({ path }) => path.endsWith('/contacts/batch/read'))).toHaveLength(2);
});

test('waits while HubSpot does not answer, and tries again', async () => {
  const signal = await openSignal();
  await signal.receive('ada@engines.example');
  const waiting = new Map([['ada@engines.example', 'waiting_for_hubspot']]);
  const problem = { status: 'error', category: 'INTERNAL_ERROR', context: {} };
  const answers = [
    { status: 503 },
    { status: 207, body: { status: 'COMPLETE', results: [], numErrors: 1, errors: [problem] } },
    { status: 429, headers: { 'retry-after': '30' } },
  ];
  for (const answer of answers) {
    fake.interrupt({ platform: 'hubspot', path: contactsPath, answer });
    await askHubspot();
    expect(await signal.listReasons()).toEqual(waiting);
    clock.aheadMs += 10 * minute;
  }
  expect(log.mock.calls).toEqual(
    ['temporary (503)', 'temporary (INTERNAL_ERROR)', 'rate_limited (429)'].map((reason) => [
      ...['warn', 'HubSpot did not say who is a customer'],
      { reason: `hubspot readContacts: ${reason}` },
    ]),
  );

  addContact('ada@engines.example', 'customer');
  await askHubspot();
  expect(await signal.listReasons()).toEqual(new Map([['ada@engines.example', 'customer']]));
});

test('one value that HubSpot refuses holds up nobody else, and is asked about later', async () => {
  const signal = await openSignal();
  const others = Array.from({ length: 120 }, (_, index) => `${index}@pumps.example`);
  await signal.receive('bad@valves.example', ...others, 'cy@refused.example');
  fake.refusedHubspotKeys.push('bad@valves.example', 'refused.example');
  await askHubspot();
  const reasons = await signal.listReasons();
  const waiting = [...reasons].filter(([, reason]) => reason === 'waiting_for_hubspot');
  expect(new Set(waiting.map(([email]) => email))).toEqual(
    new Set(['bad@valves.example', 'cy@refused.example']),
  );
  expect(others.every((email) => reasons.get(email) === 'acted')).toBe(true);

  fake.requests.length = 0;
  await askHubspot();
  expect(fake.requests).toEqual([]);

  fake.refusedHubspotKeys.length = 0;
  addContact('bad@valves.example', 'customer');
  clock.aheadMs += 61 * minute;
  await askHubspot();
  const later = await signal.listReasons();
  expect(later.get('bad@valves.example')).toBe('customer');
  expect(later.get('cy@refused.example')).toBe('acted');
});

test('while HubSpot refuses everything, turning the choice off lets the hits go on', async () => {
  const place = await openPlace();
  const [asking, stopped] = [await openSignal(place), await openSignal(place)];
  await asking.receive('ada@engines.example');
  await stopped.receive('bea@pumps.example');
  fake.interrupt({ platform: 'hubspot', path: contactsPath, times: 9, answer: { status: 403 } });
  await askHubspot();
  await askHubspot();
  expect(fake.requests).toHaveLength(2);
  expect(await stopped.listReasons()).toEqual(
    new Map([['bea@pumps.example', 'waiting_for_hubspot']]),
  );

  await stopped.stopAsking();
  await askHubspot();
  expect(await stopped.listReasons()).toEqual(new Map([['bea@pumps.example', 'acted']]));
  expect(await asking.listReasons()).toEqual(
    new Map([['ada@engines.example', 'waiting_for_hubspot']]),
  );
});

test('one account that does not answer keeps nobody else waiting', async () => {
  const [silent, other] = [await openSignal(), await openSignal()];
  await silent.receive('ada@engines.example');
  await other.receive('bea@pumps.example');
  await signOut(silent);
  await askHubspot();
  expect(await silent.listReasons()).toEqual(
    new Map([['ada@engines.example', 'waiting_for_hubspot']]),
  );
  expect(await other.listReasons()).toEqual(new Map([['bea@pumps.example', 'acted']]));
});

test('acts on nobody while HubSpot is signed out or may not read companies', async () => {
  const signal = await openSignal();
  await signal.receive('ada@engines.example');
  addContact('ada@engines.example', 'customer');
  const waiting = new Map([['ada@engines.example', 'waiting_for_hubspot']]);

  await signOut(signal);
  await askHubspot();
  expect(await signal.listReasons()).toEqual(waiting);

  fake.changeSignIn('hubspot', { withheldScopes: [hubspotCompaniesScope] });
  await connect(signal.workspaceId);
  fake.requests.length = 0;
  await askHubspot();
  expect(await signal.listReasons()).toEqual(waiting);
  expect(fake.requests).toEqual([]);

  fake.changeSignIn('hubspot', { withheldScopes: [] });
  await connect(signal.workspaceId);
  await askHubspot();
  expect(await signal.listReasons()).toEqual(new Map([['ada@engines.example', 'customer']]));
});

test('hits go on without an answer when the choice is turned off', async () => {
  const signal = await openSignal();
  await signal.receive('ada@engines.example');
  await signOut(signal);
  expect((await signal.stopAsking()).status).toBe('saved');
  await askHubspot();
  expect(await signal.listReasons()).toEqual(new Map([['ada@engines.example', 'acted']]));
});
