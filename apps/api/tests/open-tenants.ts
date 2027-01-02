import { randomUUID } from 'node:crypto';
import { signEvent, startFakeStripe } from '@swift-wing/billing/testing';
import { createConnectionAccess, readConnectionSettings } from '@swift-wing/connections';
import { approveSignIn, startFakePlatforms } from '@swift-wing/connections/testing';
import {
  beginRun,
  claimDataSource,
  createDatabase,
  migrateDatabase,
  recordVisitHits,
  replaceSubscription,
  saveAttemptOutcome,
  saveCellResult,
  saveCompanyCount,
  saveCompanySearch,
  storeVisit,
  takeRows,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { connectionsSchema } from '@swift-wing/shared';
import type { CompanyQuery, Platform } from '@swift-wing/shared';
import { afterAll, vi } from 'vitest';
import { z } from 'zod';
import { buildServer } from '../src/build-server.ts';
import { describeSignal } from './describe-signal.ts';
import { fakeBilling, planExamples } from './fake-billing.ts';
import { createImportForm, titleRules } from './open-list-api.ts';
import { describeWorkflow, waitADay } from './open-workflows-api.ts';
import { startRefusingTemporal } from './refuse-temporal.ts';
import { clerk, createToken } from './session-tokens.ts';

export type Person = { organizationId?: string; role?: 'admin' | 'member'; userId?: string };
type Answer = { status: number; text: string };

const createdSchema = z.object({ id: z.uuid() });
const columnsSchema = z.object({
  columns: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
const leadsSchema = z.object({ leads: z.array(z.object({ id: z.uuid() })) });
const startedSchema = z.object({ signInId: z.uuid(), url: z.url() });
const sitesSchema = z.object({ sites: z.array(z.object({ publicKey: z.string() })).length(1) });
const checkoutSchema = z.object({ url: z.url() });
const hitsSchema = z.object({ hits: z.array(createdSchema).length(1) });
const fileColumns = [
  { index: 0, target: { kind: 'field', field: 'name' } },
  { index: 1, target: { kind: 'field', field: 'company' } },
];

export const companyQuery: CompanyQuery = {
  technologies: ['salla', 'zid'],
  without: [],
  match: 'any',
  countries: ['SA'],
  includeUnknownCountry: true,
  seenWithinDays: 180,
  contact: 'any',
  needsProducts: false,
};

export async function openTenants() {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  await claimDataSource(database, { mode: 'live', at: new Date() });
  const now = () => new Date();
  const platforms = await startFakePlatforms({ now });
  const stripe = await startFakeStripe({ now, plans: planExamples });
  const { temporal, stop: stopTemporal } = await startRefusingTemporal();
  const routes: string[] = [];
  const connections = readConnectionSettings({
    APP_URL: 'http://localhost:5173',
    CONNECTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    ...platforms.environment,
  });
  const server = buildServer({
    billing: fakeBilling(stripe),
    clerk,
    connections,
    database,
    directory: {
      deleteOrganization: () => Promise.resolve(),
      findEmail: () => Promise.resolve('ada@example.com'),
      listMembers: () => Promise.resolve([]),
      renameOrganization: () => Promise.resolve(),
    },
    fetchPage: () => Promise.resolve({ kind: 'no_answer' }),
    findOrganizationName: (id) => Promise.resolve(`Workspace ${id}`),
    findUserName: () => Promise.resolve('Ada Lovelace'),
    isWorkerRunning: () => Promise.resolve(true),
    monthlyAllowanceMicros: 1_000_000,
    stripeServer: stripe.server,
    temporal,
    webhooks: { signingKey: 'k'.repeat(32), allowsPrivate: false },
  });
  server.addHook('onRoute', ({ method, url }) => {
    for (const name of [method].flat()) {
      if (name !== 'HEAD') {
        routes.push(`${name} ${url}`);
      }
    }
  });
  const address = await server.listen({ host: '127.0.0.1', port: 0 });
  afterAll(async () => {
    await server.close();
    await close();
    await platforms.stop();
    await stripe.stop();
    stopTemporal();
  });

  async function ask(
    person: Person | null,
    method: string,
    path: string,
    body?: FormData | object,
  ): Promise<Answer> {
    const isJson = body !== undefined && !(body instanceof FormData);
    const response = await fetch(`${address}${path}`, {
      method,
      headers: {
        ...(person === null ? {} : { authorization: `Bearer ${createToken(person)}` }),
        ...(isJson ? { 'content-type': 'application/json' } : {}),
      },
      ...(body === undefined ? {} : { body: isJson ? JSON.stringify(body) : body }),
    });
    return { status: response.status, text: await response.text() };
  }

  async function read<Schema extends z.ZodType>(
    schema: Schema,
    ...request: Parameters<typeof ask>
  ): Promise<z.output<Schema>> {
    const { status, text } = await ask(...request);
    if (status >= 300) {
      throw new Error(`${request[1]} ${request[2]}: ${String(status)} ${text}`);
    }
    return schema.parse(JSON.parse(text));
  }

  async function startSignIn(person: Person, platform: Platform) {
    const returnTo = '/settings/integrations';
    const path = `/connections/${platform}/sign-ins`;
    const { signInId, url } = await read(startedSchema, person, 'POST', path, { returnTo });
    const { code = '', state = '' } = await approveSignIn(url);
    return { signInId, callback: { platform, code, state } };
  }

  async function signIn(person: Person, platform: Platform) {
    const { signInId, callback } = await startSignIn(person, platform);
    await read(z.unknown(), person, 'POST', '/connections/sign-ins/complete', callback);
    return signInId;
  }

  async function connect(person: Person) {
    const accounts = z.object({
      accounts: z.array(z.object({ id: z.string(), unusable: z.string().nullable() })),
    });
    const path = `/connections/sign-ins/${await signIn(person, 'linkedin')}`;
    const found = await read(accounts, person, 'GET', `${path}/accounts`);
    const accountId = found.accounts.find(({ unusable }) => unusable === null)?.id;
    const connected = z.object({ connectionId: z.uuid() });
    return read(connected, person, 'POST', `${path}/account`, { accountId });
  }

  async function listenToCalendly(person: Person, workspaceId: string) {
    await signIn(person, 'calendly');
    const connected = await read(connectionsSchema, person, 'GET', '/connections');
    const calendly = connected.platforms.find(({ platform }) => platform === 'calendly');
    const access = createConnectionAccess({
      ...{ database, settings: connections, log: () => undefined, now },
    });
    return replaceSubscription(database, {
      ...{ workspaceId, connectionId: calendly?.connection?.id ?? '', replacesId: null, at: now() },
      seal: (recordId) =>
        access.vault?.seal('key', { workspaceId, recordId, column: 'signing_key' }) ?? '',
    });
  }

  async function buyPlan(person: Person) {
    const { url } = await read(checkoutSchema, person, 'POST', '/billing/plan', {
      planKey: 'growth',
      prorationDate: null,
      amountDue: 14_900,
    });
    stripe.completeCheckout(url.split('/').at(-1) ?? '');
    for (const event of stripe.store.events.splice(0)) {
      const { body, signature } = signEvent(event);
      await fetch(`${address}/webhooks/stripe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'stripe-signature': signature },
        body,
      });
    }
    const invoices = z.object({ invoices: z.array(createdSchema).min(1) });
    const billing = await vi.waitFor(() => read(invoices, person, 'GET', '/billing'), {
      timeout: 30_000,
    });
    return billing.invoices[0]?.id ?? '';
  }

  async function searchCompanies(workspaceId: string) {
    const saved = await saveCompanySearch(database, { workspaceId, query: companyQuery });
    if (saved.status !== 'saved') {
      throw new Error(saved.status);
    }
    const { attempt, queryHash, searchId } = saved;
    await saveCompanyCount(database, {
      ...{ attempt, queryHash, searchId },
      ...{ matchCount: 1, unknownCountryCount: 0, isExact: true, companies: [], costMicros: 0 },
    });
    return searchId;
  }

  async function trackForms(
    person: Person,
    {
      email,
      listId,
      ...site
    }: { email: string; listId: string; siteId: string; workspaceId: string },
  ) {
    const signal = { ...describeSignal({ ...site, listId }), requestId: randomUUID() };
    const { id: signalId } = await read(createdSchema, person, 'POST', '/signals', signal);
    await storeVisit(database, {
      ...{ ...site, visitorId: randomUUID(), at: now() },
      events: [{ id: randomUUID(), kind: 'form', path: '/contact', email }],
    });
    await recordVisitHits(database, { at: new Date(Date.now() + 10 * 60_000), limit: 20 });
    const { hits } = await read(hitsSchema, person, 'GET', '/signals');
    return { hitId: hits[0]?.id ?? '', signalId };
  }

  async function openTenant(name: string) {
    const organizationId = `org_${name}`;
    const person = { organizationId, userId: `user_${name}` };
    const send = <Schema extends z.ZodType>(schema: Schema, path: string, body?: object) =>
      read(schema, person, 'POST', path, body);

    const file = `Name,Company\n${name} Ada,${name} Engines\n${name} Alan,${name} Codes\n,None\n`;
    const importRequestId = randomUUID();
    const { id: importId } = await send(
      createdSchema,
      '/imports',
      createImportForm(file, {
        columns: fileColumns,
        name: `${name} buyers`,
        requestId: importRequestId,
      }),
    );
    const { listId } = await read(
      z.object({ listId: z.uuid() }),
      person,
      'GET',
      `/imports/${importId}`,
    );
    const list = `/lists/${listId}`;
    const head = await read(columnsSchema, person, 'GET', list);
    const [nameColumnId = '', companyColumnId = ''] = head.columns.map(({ id }) => id);
    const { leads } = await read(leadsSchema, person, 'GET', `${list}/rows`);
    const [rowId = '', otherRowId = ''] = leads.map(({ id }) => id);
    const { columnId } = await send(
      z.object({ columnId: z.uuid() }),
      `${list}/enrichment-columns`,
      { output: 'work_email', inputs: { name: nameColumnId, company: companyColumnId } },
    );
    const { runId } = await send(
      z.object({ runId: z.uuid() }),
      `${list}/columns/${columnId}/runs`,
      {
        selection: { kind: 'rows', rowIds: [rowId] },
        include: { failed: false, notFound: false, found: false, typed: false },
        limitMicros: 100_000,
      },
    );
    const { id: workspaceId } = await read(createdSchema, person, 'GET', '/workspace');
    const run = { workspaceId, runId };
    await beginRun(database, run);
    await takeRows(database, { ...run, openRowIds: [], limit: 25, at: now() });
    const attempt = { ...run, rowId, pass: 1, position: 1, outcome: 'missing_input' } as const;
    await saveAttemptOutcome(database, attempt);
    await saveCellResult(database, { ...run, rowId, result: { status: 'error' } });
    await ask(person, 'POST', '/people-searches', {
      rules: titleRules(`${name} buyer`),
      leaveOutKnown: true,
      leaveOutDoNotContact: true,
    });
    const { rows: searches } = await database.$client.query<{ id: string }>(
      `select id from people_searches where rules::text like '%' || $1 || '%'`,
      [`${name} buyer`],
    );
    const { connectionId } = await connect(person);
    const { id: audienceId } = await send(createdSchema, '/audiences', {
      companyCountries: ['US'],
      requestId: randomUUID(),
      listId,
      name: `${name} audience`,
      platforms: ['linkedin'],
      match: { name: true, email: true, phone: false },
      hasPermission: true,
      hasGooglePermission: false,
    });
    await database.$client.query(
      `insert into audience_permissions (workspace_id, audience_id, audience_name, kind, wording,
         answers, platforms, matched_by, given_by, given_by_name)
       select workspace_id, id, name, kind::audience_permission_kind, 'Example', answers, '{linkedin}',
         '{name,email}', created_by, created_by_name
       from audiences, (values ('agreement', array[$2]), ('us_notice', '{}'::text[])) as ticks(kind, answers)
       where id = $1`,
      [audienceId, `${name} tick box`],
    );
    const step = waitADay();
    const definition = describeWorkflow({ type: 'by_hand', sheetId: listId }, [step]);
    const workflowId = randomUUID();
    await send(createdSchema, '/workflows', {
      requestId: workflowId,
      name: `${name} workflow`,
      definition,
    });
    await read(z.unknown(), person, 'PATCH', `/workflows/${workflowId}`, { enabled: true });
    const { id: testId } = await send(createdSchema, '/workflow-tests', {
      requestId: randomUUID(),
      workflowId,
      definition,
      sheetId: listId,
      rowId,
    });
    const { id: siteId } = await send(createdSchema, '/sites', { domain: `${name}.example` });
    const { sites } = await read(sitesSchema, person, 'GET', '/sites');
    const { hitId, signalId } = await trackForms(person, {
      ...{ listId, siteId, workspaceId },
      email: `ada@visitor-${name}.example`,
    });
    return {
      audienceId,
      columnId,
      companyColumnId,
      companySearchId: await searchCompanies(workspaceId),
      connectionId,
      definition,
      hitId,
      importId,
      importRequestId,
      listId,
      name,
      nameColumnId,
      openSignIn: await startSignIn(person, 'google_ads'),
      organizationId,
      otherRowId,
      paymentId: await buyPlan(person),
      person,
      publicKey: sites[0]?.publicKey ?? '',
      rowId,
      runId,
      searchId: searches[0]?.id ?? '',
      signInId: await signIn(person, 'meta'),
      signalId,
      siteId,
      stepId: step.id,
      subscriptionId: await listenToCalendly(person, workspaceId),
      testId,
      workflowId,
      workspaceId,
    };
  }

  async function readRows() {
    const { rows: tables } = await database.$client.query<{ name: string }>(
      `select quote_ident(table_name) as name from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`,
    );
    const rows = await Promise.all(
      tables.map(async ({ name }) => {
        const found = await database.$client.query<{ row: string }>(
          `select to_jsonb(t)::text as row from ${name} t`,
        );
        return found.rows.map(({ row }) => `${name} ${row}`);
      }),
    );
    return rows.flat();
  }

  return { ask, openTenant, readRows, routes };
}

export type Tenant = Awaited<ReturnType<Awaited<ReturnType<typeof openTenants>>['openTenant']>>;
