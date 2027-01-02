import type { LeftOutGroup, TickNeed } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, now } from './columns.ts';
import { platform } from './connection.ts';
import { sheetRows, sheets } from './sheet.ts';
import { workspaces } from './workspace.ts';

export const targetStatus = pgEnum('audience_target_status', [
  'making',
  'matching',
  'ready',
  'too_small',
  'failed',
]);
export const syncKind = pgEnum('audience_sync_kind', [
  'first',
  'daily',
  'change',
  'manual',
  'repair',
]);
export const syncStatus = pgEnum('audience_sync_status', ['running', 'finished', 'failed']);
export const syncFailure = pgEnum('audience_sync_failure', [
  'signed_out',
  'no_permission',
  'terms_not_accepted',
  'account_closed',
  'too_many_audiences',
  'blocked',
  'in_use',
  'not_eligible',
  'refused',
  'no_answer',
]);
export const memberState = pgEnum('audience_member_state', [
  'pending_add',
  'pending_replace',
  'sent',
  'pending_remove',
  'refused',
]);
export const permissionKind = pgEnum('audience_permission_kind', [
  'ads_use',
  'google_first_party',
  'agreement',
  'us_notice',
]);

export const audiences = pgTable(
  'audiences',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    requestId: uuid().notNull().unique(),
    sheetId: uuid(),
    name: text().notNull(),
    matchesName: boolean().notNull(),
    matchesEmail: boolean().notNull(),
    matchesPhone: boolean().notNull(),
    dailyMinute: integer().notNull(),
    nextCheckAt: instant().notNull(),
    pausedAt: instant(),
    createdBy: text().notNull(),
    createdByName: text().notNull(),
    createdAt: now(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.workspaceId, t.id),
    foreignKey({
      columns: [t.workspaceId, t.sheetId],
      foreignColumns: [sheets.workspaceId, sheets.id],
    }).onDelete('set null'),
    uniqueIndex('audiences_name')
      .on(t.workspaceId, sql`lower(${t.name})`)
      .where(sql`${t.deletedAt} is null`),
    index().on(t.sheetId),
    index('audiences_due')
      .on(t.nextCheckAt)
      .where(sql`${t.deletedAt} is null and ${t.pausedAt} is null`),
    check('audiences_matches', sql`${t.matchesName} or ${t.matchesEmail} or ${t.matchesPhone}`),
    check('audiences_minute', sql`${t.dailyMinute} between 0 and 1439`),
    check('audiences_name_length', sql`char_length(${t.name}) between 1 and 100`),
  ],
);

export const audienceTargets = pgTable(
  'audience_targets',
  {
    id: id(),
    workspaceId: uuid().notNull(),
    audienceId: uuid().notNull(),
    platform: platform().notNull(),
    externalAccountId: text().notNull(),
    externalAudienceId: text(),
    externalName: text(),
    makeStartedAt: instant(),
    status: targetStatus().notNull().default('making'),
    failure: syncFailure(),
    requestedRevision: integer().notNull().default(1),
    requestedKind: syncKind().notNull().default('first'),
    syncedRevision: integer().notNull().default(0),
    listReadAt: instant(),
    changeSeenAt: instant(),
    removalPlanId: uuid(),
    leadCount: integer().notNull().default(0),
    usableCount: integer().notNull().default(0),
    leftOut: jsonb().$type<LeftOutGroup[]>().notNull().default([]),
    tickNeeds: jsonb().$type<TickNeed[]>().notNull().default([]),
    needsCountedAt: instant(),
    matchedCount: integer(),
    isMatchedExact: boolean(),
    waitingSince: instant(),
    lastSyncedAt: instant(),
    createdAt: now(),
    removedAt: instant(),
    removeFailure: syncFailure(),
    goneAt: instant(),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.audienceId],
      foreignColumns: [audiences.workspaceId, audiences.id],
    }).onDelete('cascade'),
    uniqueIndex('audience_targets_one')
      .on(t.audienceId, t.platform)
      .where(sql`${t.removedAt} is null`),
    index().on(t.workspaceId, t.platform),
    index('audience_targets_open')
      .on(t.id)
      .where(sql`${t.requestedRevision} > ${t.syncedRevision}`),
    index('audience_targets_waiting')
      .on(t.waitingSince)
      .where(sql`${t.waitingSince} is not null`),
    check('audience_targets_platform', sql`${t.platform} in ('linkedin', 'meta', 'google_ads')`),
    check('audience_targets_failure', sql`(${t.status} = 'failed') = (${t.failure} is not null)`),
    check('audience_targets_revision', sql`${t.syncedRevision} <= ${t.requestedRevision}`),
    check(
      'audience_targets_counts',
      sql`${t.usableCount} between 0 and ${t.leadCount} and (${t.matchedCount} is null or ${t.matchedCount} >= 0)`,
    ),
  ],
);

export const audienceMembers = pgTable(
  'audience_members',
  {
    id: id(),
    targetId: uuid()
      .notNull()
      .references(() => audienceTargets.id, { onDelete: 'cascade' }),
    memberKey: text().notNull(),
    identifiers: text().array().notNull(),
    state: memberState().notNull(),
    details: text(),
    detailsHash: text(),
    sentDetails: text(),
    seenIn: uuid().notNull(),
    sentAt: instant(),
    refusedIn: uuid(),
  },
  (t) => [
    unique().on(t.targetId, t.memberKey),
    index().on(t.targetId, t.state, t.id),
    index('audience_members_identifiers').using('gin', t.identifiers),
    check(
      'audience_members_sent',
      sql`${t.state} not in ('sent', 'pending_replace', 'pending_remove') or ${t.sentDetails} is not null`,
    ),
  ],
);

export const audienceSyncs = pgTable(
  'audience_syncs',
  {
    id: id(),
    targetId: uuid()
      .notNull()
      .references(() => audienceTargets.id, { onDelete: 'cascade' }),
    kind: syncKind().notNull(),
    revision: integer().notNull(),
    status: syncStatus().notNull().default('running'),
    failure: syncFailure(),
    plannedCount: integer(),
    addedCount: integer().notNull().default(0),
    removedCount: integer().notNull().default(0),
    refusedCount: integer().notNull().default(0),
    leftOutCount: integer().notNull().default(0),
    notRemovedCount: integer().notNull().default(0),
    planId: uuid(),
    externalRequestIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    startedAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    uniqueIndex('audience_syncs_one_running')
      .on(t.targetId)
      .where(sql`${t.status} = 'running'`),
    index().on(t.targetId, t.startedAt),
    check('audience_syncs_finished', sql`(${t.status} = 'running') = (${t.finishedAt} is null)`),
    check('audience_syncs_failure', sql`(${t.status} = 'failed') = (${t.failure} is not null)`),
  ],
);

export const audienceAdditions = pgTable(
  'audience_additions',
  {
    audienceId: uuid()
      .notNull()
      .references(() => audiences.id, { onDelete: 'cascade' }),
    rowId: uuid()
      .notNull()
      .references(() => sheetRows.id, { onDelete: 'cascade' }),
    workflowId: uuid().notNull(),
    createdAt: now(),
  },
  (t) => [primaryKey({ columns: [t.audienceId, t.rowId, t.workflowId] }), index().on(t.rowId)],
);

export const audiencePermissions = pgTable(
  'audience_permissions',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    audienceId: uuid().references(() => audiences.id, { onDelete: 'set null' }),
    audienceName: text().notNull(),
    kind: permissionKind().notNull(),
    wording: text().notNull(),
    answers: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    platforms: platform().array().notNull(),
    matchedBy: text().array().notNull(),
    givenBy: text().notNull(),
    givenByName: text().notNull(),
    givenAt: now(),
  },
  (t) => [index().on(t.workspaceId, t.givenAt), index().on(t.audienceId)],
);
