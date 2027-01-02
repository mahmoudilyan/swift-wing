import { randomUUID } from 'node:crypto';
import type { ConnectionAccess } from '@swift-wing/connections';
import { connectAccount } from '@swift-wing/connections/testing';
import {
  createAudience,
  deleteWorkspace,
  ensureWorkspace,
  findWorkspaceState,
  importLeads,
  listPurgeableWorkspaces,
  purgeWorkspaceRecord,
  purgeWorkspaceSheets,
  saveCompanyCountries,
  startWorkspacePurge,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { AdPlatform, AudienceMatch } from '@swift-wing/shared';
import { z } from 'zod';

const platformNames = ['linkedin', 'meta', 'google_ads', 'hubspot', 'slack', 'calendly'] as const;
const changeNames = [
  'account_closed',
  'google_not_eligible',
  'in_use',
  'linkedin_disconnected',
  'linkedin_ends_soon',
  'linkedin_people_to_take_out',
  'list_deleted',
  'many_answers',
  'many_groups',
  'meta_disconnected',
  'meta_signed_out',
  'no_answer',
  'not_confirmed',
  'other_answers',
  'paused',
  'people_to_take_out',
  'platform_in_use',
  'removals_refused',
  'sample_data',
  'sending',
  'terms_not_accepted',
  'workflow_fills',
] as const;

export const adsScenarioSchema = z.object({
  accounts: z.array(z.enum(platformNames)).default([...platformNames]),
  changes: z.array(z.enum(changeNames)).default([]),
  companyCountries: z.array(z.string()).default(['US']),
  hasAudiences: z.boolean().default(false),
  hasLists: z.boolean().default(true),
});
type AdsScenario = z.output<typeof adsScenarioSchema>;
type ChangeName = (typeof changeNames)[number];

type Target = {
  leads: number;
  matched: number | null;
  status: 'matching' | 'ready' | 'too_small';
  syncedMinutesAgo: number;
};
type ExampleAudience = {
  list: string;
  match: AudienceMatch;
  name: string;
  targets: Partial<Record<AdPlatform, Target>>;
};

const fields = [
  'name',
  'company',
  'work_email',
  'country',
  'agreed_to_ads_on',
  'ads_agreement',
] as const;
const person = { userId: 'user_example', userName: 'Ines Falk' };
const forgetAnswer = 'delete from company_countries where workspace_id = $1';
const ticks = { answers: ['Tick box on our website'], usNotice: true, google: true };
const byEmail = { name: false, email: true, phone: false };
const byEmailAndName = { name: true, email: true, phone: false };
const minute = 60_000;
const day = 24 * 60 * minute;

const lists = [
  { name: 'Operations leaders, spring outbound', leadCount: 120, withEmail: 120 },
  { name: 'Verified emails, every list', leadCount: 338, withEmail: 338 },
  { name: 'Freight buyers', leadCount: 400, withEmail: 158 },
  { name: 'Food producers, DACH', leadCount: 2100, withEmail: 0 },
];

const fairList = { name: 'Fair visitors', leadCount: 400, withEmail: 400 };
const fairAnswers = [
  'Tick box in our plugin',
  'Form on our website, https://shop.example/terms',
  'Signed paper at the fair in Berlin',
  'x'.repeat(300),
  'نموذج على موقعنا',
  'Webinar sign-up',
  'Phone call, written down by us',
  'Tick box in our shop',
];

function readAgreement(name: string, index: number) {
  const isGerman = name === fairList.name && index % 2 === 0;
  const answer = fairAnswers[Math.floor(Math.sqrt(index / 2)) % fairAnswers.length] ?? '';
  return isGerman ? ['Germany', '2026-04-03', answer] : ['United States', '', ''];
}

const exampleAudiences: ExampleAudience[] = [
  {
    name: 'Operations leaders',
    list: 'Operations leaders, spring outbound',
    match: byEmailAndName,
    targets: { linkedin: { leads: 120, matched: 94, status: 'too_small', syncedMinutesAgo: 65 } },
  },
  {
    name: 'Verified contacts',
    list: 'Verified emails, every list',
    match: byEmail,
    targets: {
      meta: { leads: 338, matched: 145, status: 'ready', syncedMinutesAgo: 5 },
      google_ads: { leads: 338, matched: null, status: 'matching', syncedMinutesAgo: 0 },
    },
  },
  {
    name: 'Freight buyers',
    list: 'Freight buyers',
    match: byEmailAndName,
    targets: {
      linkedin: { leads: 400, matched: 312, status: 'ready', syncedMinutesAgo: 65 },
      meta: { leads: 400, matched: 68, status: 'ready', syncedMinutesAgo: 65 },
    },
  },
  {
    name: 'Food producers, DACH',
    list: 'Food producers, DACH',
    match: byEmailAndName,
    targets: { linkedin: { leads: 2100, matched: 1596, status: 'ready', syncedMinutesAgo: 5 } },
  },
];

const history = [
  { platform: 'linkedin', kind: 'daily', daysAgo: 0, added: 12, removed: 3, leftOut: 0 },
  { platform: 'meta', kind: 'daily', daysAgo: 0, added: 5, removed: 1, leftOut: 242 },
  { platform: 'linkedin', kind: 'daily', daysAgo: 1, added: 0, removed: 0, leftOut: 9 },
  { platform: 'meta', kind: 'daily', daysAgo: 1, added: 0, removed: 0, leftOut: 246 },
  { platform: 'linkedin', kind: 'first', daysAgo: 8, added: 391, removed: 0, leftOut: 9 },
  { platform: 'meta', kind: 'first', daysAgo: 8, added: 154, removed: 0, leftOut: 246 },
];

const signedOutTwoDaysAgo = `update connections set status = 'signed_out',
  signed_out_at = now() - interval '2 days', access_token = null
  where workspace_id = $1 and platform = 'meta'`;
const fail = (platform: AdPlatform, failure: string) =>
  `update audience_targets set status = 'failed', failure = '${failure}'
    where workspace_id = $1 and platform = '${platform}'`;

const disconnectTwoDaysAgo = (platform: AdPlatform) =>
  `update connections set status = 'closed', closed_at = now() - interval '2 days',
    access_token = null, refresh_token = null where workspace_id = $1 and platform = '${platform}'`;
const takeOutThree = (platform: AdPlatform) =>
  `insert into audience_members (target_id, member_key, identifiers, state, sent_details, seen_in)
    select audience_targets.id, key, array[key], 'pending_remove', key, audience_targets.id
    from audience_targets join audiences on audiences.id = audience_id,
      unnest(array['one', 'two', 'three']) as key
    where audience_targets.workspace_id = $1 and platform = '${platform}' and name = 'Freight buyers'`;

const changeStatements: Record<ChangeName, readonly string[]> = {
  account_closed: [fail('linkedin', 'account_closed')],
  google_not_eligible: [fail('google_ads', 'not_eligible')],
  terms_not_accepted: [fail('meta', 'terms_not_accepted')],
  no_answer: [
    `update audience_targets set status = 'matching', matched_count = null,
      is_matched_exact = null, waiting_since = now() - interval '4 days'
      where workspace_id = $1 and platform = 'linkedin'`,
  ],
  in_use: [
    `update audiences set deleted_at = now()
      where workspace_id = $1 and name = 'Food producers, DACH'`,
    `update audience_targets set removed_at = now(), remove_failure = 'in_use'
      from audiences where audiences.id = audience_id and deleted_at is not null
      and audience_targets.workspace_id = $1`,
  ],
  linkedin_disconnected: [disconnectTwoDaysAgo('linkedin')],
  linkedin_people_to_take_out: [takeOutThree('linkedin')],
  linkedin_ends_soon: [
    `update connections set sign_in_ends_at = now() + interval '3 days'
      where workspace_id = $1 and platform = 'linkedin'`,
  ],
  list_deleted: [
    `update sheets set deleted_at = now() where workspace_id = $1 and name = 'Freight buyers'`,
  ],
  many_answers: [],
  many_groups: [
    `update audience_targets set left_out = '[
        {"country":"SA","reason":"closed","count":121},{"country":null,"reason":"no_agreement","count":44},
        {"country":"GS","reason":"no_agreement","count":31},{"country":"DE","reason":"not_confirmed","count":20},
        {"country":"US","reason":"no_details","count":12},{"country":"US","reason":"same_person","count":9},
        {"country":"FR","reason":"found_details","count":5}]'
      from audiences where audiences.id = audience_id and audiences.name = 'Freight buyers'
      and audience_targets.workspace_id = $1 and platform = 'meta'`,
  ],
  meta_signed_out: [
    signedOutTwoDaysAgo,
    `update audience_targets set last_synced_at = now() - interval '2 days'
      where workspace_id = $1 and platform = 'meta'`,
  ],
  meta_disconnected: [disconnectTwoDaysAgo('meta')],
  not_confirmed: [
    'delete from audience_permissions where workspace_id = $1',
    `update audience_targets set list_read_at = clock_timestamp(),
      needs_counted_at = clock_timestamp(), tick_needs = jsonb_build_array(
      jsonb_build_object('kind', 'us_notice', 'needed', lead_count, 'leftOut', lead_count, 'kept', 0,
        'otherAnswers', 0, 'otherKept', 0)), left_out = jsonb_build_array(
      jsonb_build_object('country', 'US', 'reason', 'not_confirmed', 'count', lead_count))
      where workspace_id = $1`,
  ],
  other_answers: [
    `update audience_targets set list_read_at = clock_timestamp(),
      needs_counted_at = clock_timestamp(), tick_needs = jsonb_build_array(
      jsonb_build_object('kind', 'agreement', 'needed', 0, 'leftOut', 0, 'kept', 0,
        'otherAnswers', 20, 'otherKept', 3)), left_out = jsonb_build_array(
      jsonb_build_object('country', 'DE', 'reason', 'not_confirmed', 'count', 20)) where workspace_id = $1`,
  ],
  paused: [`update audiences set paused_at = now() where workspace_id = $1`],
  people_to_take_out: [takeOutThree('meta')],
  platform_in_use: [
    `update audience_targets set removed_at = now(), remove_failure = 'in_use'
      from audiences where audiences.id = audience_id and audiences.name = 'Freight buyers'
      and audience_targets.workspace_id = $1 and platform = 'meta'`,
  ],
  removals_refused: [
    `update audience_targets set status = 'failed', failure = 'no_permission'
      where workspace_id = $1 and platform = 'meta'`,
  ],
  sample_data: [],
  workflow_fills: [
    `insert into audience_additions (audience_id, row_id, workflow_id)
      select audiences.id, sheet_rows.id, audiences.id from audiences, sheet_rows
        join sheets on sheets.id = sheet_id
      where audiences.workspace_id = $1 and sheets.workspace_id = $1 and position <= 3
        and audiences.name = 'Freight buyers' and sheets.name = 'Verified emails, every list'`,
  ],
  sending: [
    `update audience_targets set requested_revision = requested_revision + 1
      where workspace_id = $1 and platform = 'linkedin'`,
    `insert into audience_syncs (target_id, kind, revision, planned_count, added_count)
      select id, 'manual', requested_revision, 2100, 1200 from audience_targets
      where workspace_id = $1 and platform = 'linkedin'`,
  ],
};

type AdsScenarioOptions = { access: ConnectionAccess; database: Database };

function chooseLists({ changes, hasLists }: AdsScenario) {
  const wanted = changes.includes('many_answers') ? [...lists, fairList] : lists;
  return hasLists ? wanted : [];
}

function listStatements({ changes, companyCountries }: AdsScenario) {
  return [
    ...(companyCountries.length === 0 ? [forgetAnswer] : []),
    ...changes.flatMap((name) => changeStatements[name]),
  ];
}

export function createAdsScenarios({ access, database }: AdsScenarioOptions) {
  const query = (text: string, values: readonly unknown[]) =>
    database.$client.query(text, [...values]);

  async function removeWorkspace(organizationId: string) {
    const workspace = await findWorkspaceState(database, organizationId);
    if (workspace === undefined) {
      return;
    }
    const workspaceId = workspace.id;
    const deletedBefore = new Date(1);
    await deleteWorkspace(database, { workspaceId, at: new Date(0) });
    await startWorkspacePurge(database, { workspaceId, deletedBefore, at: new Date() });
    await query('delete from audiences where workspace_id = $1', [workspaceId]);
    await purgeWorkspaceSheets(database, workspaceId);
    for (const deleted of await listPurgeableWorkspaces(database, { deletedBefore })) {
      await purgeWorkspaceRecord(database, deleted);
    }
  }

  async function makeList(workspaceId: string, { leadCount, name, withEmail }: (typeof lists)[0]) {
    const result = await importLeads(database, {
      workspaceId,
      requestId: randomUUID(),
      destination: { name },
      fileName: 'leads.csv',
      fileColumns: fields,
      targets: fields.map((field) => ({ kind: 'field', field })),
      rows: Array.from({ length: leadCount }, (_, index) => {
        const email = index < withEmail ? `lead${index}@company${index}.example` : '';
        const cells = [
          `Ada Lovelace ${index}`,
          `Company ${index}`,
          email,
          ...readAgreement(name, index),
        ];
        return { lineNumber: index + 2, cells, original: cells, summary: '' };
      }),
      rejections: [],
    });
    if (result.status !== 'imported') {
      throw new Error(result.status);
    }
    return result.listId;
  }

  async function saveTarget(audienceId: string, platform: string, target: Target) {
    await query(
      `update audience_targets set status = $3::audience_target_status, lead_count = $4::int, usable_count = $4::int,
         matched_count = $5::int,
         is_matched_exact = case when $5::int is not null then $6::boolean end,
         synced_revision = requested_revision, last_synced_at = $7::timestamptz,
         external_audience_id = $8::text, waiting_since = case when $5::int is null then now() end
       where audience_id = $1 and platform = $2::platform`,
      [
        audienceId,
        platform,
        target.status,
        target.leads,
        target.matched,
        platform === 'linkedin',
        new Date(Date.now() - target.syncedMinutesAgo * minute),
        randomUUID(),
      ],
    );
  }

  async function saveHistory(audienceId: string) {
    const lastCheck = new Date(Date.now() - 65 * minute);
    await query(
      `update audience_targets set needs_counted_at = $2::timestamptz, left_out =
         case when platform = 'meta' then '[{"country":"US","reason":"no_details","count":242}]'::jsonb
         else '[]' end where audience_id = $1`,
      [audienceId, lastCheck],
    );
    for (const [index, sync] of [...history.entries()].toReversed()) {
      const at = new Date(lastCheck.getTime() - sync.daysAgo * day - index);
      await query(
        `insert into audience_syncs (target_id, kind, revision, status, planned_count, added_count,
           removed_count, left_out_count, started_at, finished_at)
         select id, $3::audience_sync_kind, 1, 'finished', $4::int + $5::int, $4::int, $5::int,
           $6::int, $7::timestamptz, $7::timestamptz
         from audience_targets where audience_id = $1 and platform = $2::platform`,
        [audienceId, sync.platform, sync.kind, sync.added, sync.removed, sync.leftOut, at],
      );
    }
  }

  async function makeAudience(
    workspaceId: string,
    sheetId: string,
    { match, name, targets }: ExampleAudience,
  ) {
    const platforms = (['linkedin', 'meta', 'google_ads'] as const).filter(
      (platform) => targets[platform] !== undefined,
    );
    const created = await createAudience(database, {
      workspaceId,
      sheetId,
      requestId: randomUUID(),
      name,
      platforms,
      match,
      ticks,
      dailyMinute: 1000,
      nextCheckAt: new Date(Date.now() + day),
      at: new Date(),
      person,
    });
    if (created.status !== 'created') {
      throw new Error(created.status);
    }
    await query('update audiences set created_at = $2 where id = $1', [
      created.audienceId,
      new Date(Date.now() - (8 - exampleAudiences.findIndex((one) => one.name === name)) * day),
    ]);
    for (const [platform, target] of Object.entries(targets)) {
      await saveTarget(created.audienceId, platform, target);
    }
    if (name === 'Freight buyers') {
      await saveHistory(created.audienceId);
    }
    return created.audienceId;
  }

  function saveAnswer(workspaceId: string, countries: readonly string[]) {
    return database.transaction((transaction) =>
      saveCompanyCountries(transaction, { workspaceId, countries, person, at: new Date() }),
    );
  }

  async function prepare(organizationId: string, scenario: AdsScenario) {
    const { accounts, changes, companyCountries, hasAudiences } = scenario;
    await removeWorkspace(organizationId);
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId: organizationId,
      monthlyAllowanceMicros: null,
    });
    await saveAnswer(workspaceId, companyCountries.length === 0 ? ['US'] : companyCountries);
    const listIds: Record<string, string> = {};
    for (const list of chooseLists(scenario)) {
      listIds[list.name] = await makeList(workspaceId, list);
    }
    for (const platform of accounts) {
      await connectAccount({ database, access, workspaceId, platform });
    }
    const audienceIds: Record<string, string> = {};
    for (const example of hasAudiences ? exampleAudiences : []) {
      const sheetId = listIds[example.list] ?? '';
      audienceIds[example.name] = await makeAudience(workspaceId, sheetId, example);
    }
    for (const statement of listStatements(scenario)) {
      await query(statement, [workspaceId]);
    }
    await query('update data_source set mode = $1::text, data_kind = $1::text::data_kind', [
      changes.includes('sample_data') ? 'sample' : 'live',
    ]);
    return { audienceIds, listIds };
  }

  return { prepare };
}
