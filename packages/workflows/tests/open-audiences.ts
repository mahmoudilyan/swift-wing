import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startFakePlatforms, connectAccount } from '@swift-wing/connections/testing';
import {
  addToDoNotContact,
  createAudience,
  createDatabase,
  ensureWorkspace,
  importLeads,
  migrateDatabase,
  saveCompanyCountries,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { leadKeys } from '@swift-wing/shared';
import type { AdPlatform, AudienceMatch, LeadField } from '@swift-wing/shared';
import { activityInfo } from '@temporalio/activity';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, DefaultLogger, Runtime, Worker } from '@temporalio/worker';
import { afterAll, beforeAll, beforeEach, vi } from 'vitest';
import {
  createAudienceActivities,
  createAudiencesActivities,
  createAudienceTools,
} from '../src/areas/audiences-activities.ts';
import type { AudienceActivities } from '../src/audiences/audience-activity-types.ts';
import type { AreaContext } from '../src/index.ts';
import { audienceRemove, audienceResult, audienceSync, connectionClose } from '../src/workflows.ts';
import { createAreaContext } from './area-context.ts';

const fields = [
  'name',
  'company',
  'work_email',
  'phone',
  'country',
  'agreed_to_ads_on',
  'ads_agreement',
] as const satisfies readonly LeadField[];
export type AudienceLead = Partial<Record<(typeof fields)[number], string>>;
const usualLead: AudienceLead = { country: 'United States' };
export const agreed = { agreed_to_ads_on: '2026-04-03', ads_agreement: 'Tick box in our plugin' };
const byEmail: AudienceMatch = { name: false, email: true, phone: false };
const everyTick = ['agreement', 'us_notice', 'google_first_party'] as const;
type TickKind = (typeof everyTick)[number];
type Tick = { kind: TickKind; match?: AudienceMatch; answers?: readonly string[] };
type Change = (activities: AudienceActivities) => Partial<AudienceActivities>;

const workflows = { audienceSync, audienceResult, audienceRemove, connectionClose };
const workflowBundle = bundleWorkflowCode({
  workflowsPath: fileURLToPath(new URL('../src/workflows.ts', import.meta.url)),
});

export function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function isHash(identifier: string) {
  return /^[0-9a-f]{64}$/.test(identifier);
}

export function hashEmails(emails: readonly string[]) {
  return emails.map(hash).toSorted();
}

function readSkippedMs(startedAt: number) {
  try {
    return Math.max(0, activityInfo().currentAttemptScheduledTimestampMs - startedAt);
  } catch {
    return 0;
  }
}

export async function openAudiences() {
  Runtime.install({
    logger: new DefaultLogger('ERROR'),
    telemetryOptions: { logging: { filter: 'ERROR' } },
  });
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  const clock = { aheadMs: 0 };
  const server = { startedAt: 0 };
  const now = () => new Date(Date.now() + readSkippedMs(server.startedAt) + clock.aheadMs);
  const fake = await startFakePlatforms({ now: () => new Date(Date.now() + clock.aheadMs) });
  const log = vi.fn<AreaContext['log']>();
  const signalWithStart = vi.fn(() => Promise.resolve(true));
  const settings = {
    APP_URL: 'http://localhost:5173',
    CONNECTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    ...fake.environment,
  };
  let temporal: TestWorkflowEnvironment;

  function openArea(environment: NodeJS.ProcessEnv = settings) {
    const context = createAreaContext({ database, environment, log, now, signalWithStart });
    const { maintenance = {}, purge = {} } = createAudiencesActivities(context);
    return {
      context,
      tools: createAudienceTools(context),
      job: async (name: string) => {
        const job = maintenance[name] ?? purge[name];
        if (job === undefined) {
          throw new Error(`There is no job ${name}`);
        }
        await job();
      },
    };
  }

  const area = openArea();
  const { access } = area.tools;

  beforeAll(async () => {
    temporal = await TestWorkflowEnvironment.createTimeSkipping();
  });
  beforeEach(() => {
    fake.clearInterruptions();
    fake.requests.length = 0;
    fake.setMatchRate(undefined);
    clock.aheadMs = 0;
    log.mockClear();
    signalWithStart.mockClear();
  });
  afterAll(async () => {
    await temporal.teardown();
    await fake.stop();
    await close();
  });

  async function query<Row extends object>(text: string, values: readonly unknown[] = []) {
    const { rows } = await database.$client.query<Row>(text, [...values]);
    return rows;
  }

  function saveCountries(workspaceId: string, countries: readonly string[]) {
    const person = { userId: 'user_ada', userName: 'Ada' };
    return database.transaction((transaction) =>
      saveCompanyCountries(transaction, { workspaceId, countries, person, at: now() }),
    );
  }

  async function createWorkspace() {
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId: `org_${randomUUID()}`,
      monthlyAllowanceMicros: null,
    });
    await saveCountries(workspaceId, ['US']);
    return workspaceId;
  }

  async function createList(workspaceId: string, leads: readonly AudienceLead[]) {
    const result = await importLeads(database, {
      workspaceId,
      requestId: randomUUID(),
      destination: { name: 'Buyers' },
      fileName: 'buyers.csv',
      fileColumns: fields,
      targets: fields.map((field) => ({ kind: 'field', field })),
      rows: leads.map((lead, index) => {
        const cells = fields.map((field) => ({ ...usualLead, ...lead })[field] ?? '');
        return { lineNumber: index + 2, cells, original: cells, summary: '' };
      }),
      rejections: [],
    });
    if (result.status !== 'imported') {
      throw new Error(result.status);
    }
    return result.listId;
  }

  function changeLeads(sheetId: string) {
    const rowAt =
      '(select id from sheet_rows where sheet_id = $1 order by position, id offset $2 limit 1)';
    const setField = (index: number, field: LeadField, value: string) =>
      query(
        `update sheet_rows set values = values || jsonb_build_object(
           (select key::text from sheet_columns where sheet_id = $1 and field = $4), $3::text)
         where id = ${rowAt}`,
        [sheetId, index, value, field],
      );
    return {
      setEmail: (index: number, email: string) => setField(index, 'work_email', email),
      setField,
      setFound: (index: number, field: LeadField) =>
        query(
          `update sheet_rows set origins = origins || jsonb_build_object(
             (select key::text from sheet_columns where sheet_id = $1 and field = $3), 'finder')
           where id = ${rowAt}`,
          [sheetId, index, field],
        ),
      setDeleted: (index: number, isDeleted: boolean) =>
        query(
          `update sheet_rows set deleted_at = case when $3 then now() end where id = ${rowAt}`,
          [sheetId, index, isDeleted],
        ),
      rowIds: async () => {
        const rows = await query<{ id: string }>(
          'select id from sheet_rows where sheet_id = $1 order by position, id',
          [sheetId],
        );
        return rows.map(({ id }) => id);
      },
    };
  }

  async function createSynced({
    leads,
    match = byEmail,
    platform = 'linkedin',
    ticks = everyTick,
    workspaceId: ownWorkspace,
  }: {
    leads: readonly AudienceLead[];
    match?: AudienceMatch;
    platform?: AdPlatform;
    ticks?: readonly TickKind[];
    workspaceId?: string;
  }) {
    const workspaceId = ownWorkspace ?? (await createWorkspace());
    const connectionId = await connectAccount({ database, access, workspaceId, platform });
    const sheetId = await createList(workspaceId, leads);
    const created = await createAudience(database, {
      workspaceId,
      sheetId,
      match,
      requestId: randomUUID(),
      name: `Freight buyers ${randomUUID()}`,
      platforms: [platform],
      ticks: { answers: [], usNotice: false, google: false },
      dailyMinute: 360,
      nextCheckAt: new Date(Date.now() + 86_400_000),
      at: now(),
      person: { userId: 'user_ada', userName: 'Ada' },
    });
    const targetId = created.status === 'created' ? created.targetIds[0] : undefined;
    if (created.status !== 'created' || targetId === undefined) {
      throw new Error(created.status);
    }
    const { audienceId } = created;
    const tick = ({ kind, answers = [], match: ways = match }: Tick) =>
      query(
        `insert into audience_permissions (workspace_id, audience_id, audience_name, kind, wording,
           answers, platforms, matched_by, given_by, given_by_name)
         values ($1, $2, 'Buyers', $3, 'Yes', $4, array[$5]::platform[], $6, 'user_ada', 'Ada')`,
        [
          ...[workspaceId, audienceId, kind, answers, platform],
          Object.entries(ways).flatMap(([way, isUsed]) => (isUsed ? [way] : [])),
        ],
      );
    for (const kind of ticks) {
      await tick({ kind, answers: kind === 'agreement' ? [agreed.ads_agreement] : [] });
    }
    const readTargetRow = async () => {
      const [row] = await query<Record<string, unknown>>(
        'select * from audience_targets where id = $1',
        [targetId],
      );
      return row ?? {};
    };
    return {
      workspaceId,
      connectionId,
      sheetId,
      targetId,
      platform,
      audienceId,
      leads: changeLeads(sheetId),
      tick,
      setMatch: ({ name, email, phone }: AudienceMatch) =>
        query(
          `update audiences set matches_name = $2, matches_email = $3, matches_phone = $4
           where id = $1`,
          [audienceId, name, email, phone],
        ),
      readTargetRow,
      readPeople: () =>
        fake
          .listAudiences(platform)
          .filter(({ reference }) => reference.includes(targetId))
          .map(({ people }) => people.flat().filter(isHash).toSorted()),
      listSyncs: () =>
        query<Record<string, unknown>>(
          'select * from audience_syncs where target_id = $1 order by id',
          [targetId],
        ),
      request: (kind = 'manual') =>
        query(
          `update audience_targets set requested_revision = requested_revision + 1,
             requested_kind = $2 where id = $1`,
          [targetId, kind],
        ),
      optOut: (email: string) =>
        addToDoNotContact(database, { workspaceId, leadKeys: leadKeys({ work_email: email }) }),
    };
  }

  async function withWorker<Result>(
    work: (client: TestWorkflowEnvironment['client']) => Promise<Result>,
    { change, environment }: { change?: Change; environment?: NodeJS.ProcessEnv } = {},
  ) {
    const activities = createAudienceActivities(openArea(environment).tools);
    const worker = await Worker.create({
      connection: temporal.nativeConnection,
      taskQueue: 'audiences',
      workflowBundle: await workflowBundle,
      activities: { ...activities, ...change?.(activities) },
    });
    server.startedAt = await temporal.currentTimeMs();
    return worker.runUntil(() => work(temporal.client));
  }

  function run(
    workflow: keyof typeof workflows,
    id: string,
    options: { change?: Change; environment?: NodeJS.ProcessEnv } = {},
  ) {
    return withWorker(async (client) => {
      const workflowId = `${workflow}-${randomUUID()}`;
      await client.workflow.execute(workflows[workflow], {
        workflowId,
        taskQueue: 'audiences',
        args: [id],
      });
      return workflowId;
    }, options);
  }

  async function readHistory(workflowId: string) {
    const history = await temporal.client.workflow.getHandle(workflowId).fetchHistory();
    const texts: string[] = [];
    JSON.stringify(history, (_key, value: unknown) => {
      if (value instanceof Uint8Array) {
        texts.push(Buffer.from(value).toString());
      }
      return value;
    });
    return texts.join('\n') + JSON.stringify(history);
  }

  return {
    access,
    clock,
    createSynced,
    createWorkspace,
    database,
    fake,
    job: area.job,
    log,
    openArea,
    query,
    readHistory,
    run,
    saveCountries,
    settings,
    signalWithStart,
    sync: (targetId: string, options?: Parameters<typeof run>[2]) =>
      run('audienceSync', targetId, options),
    withWorker,
  };
}
