import { platforms } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, now } from './columns.ts';
import { workspaces } from './workspace.ts';

export const platform = pgEnum('platform', platforms);
export const connectionStatus = pgEnum('connection_status', [
  'connected',
  'signed_out',
  'closing',
  'closed',
]);
export const signInStatus = pgEnum('sign_in_status', [
  'started',
  'exchanging',
  'choosing',
  'finished',
  'failed',
]);

export const connections = pgTable(
  'connections',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    platform: platform().notNull(),
    status: connectionStatus().notNull().default('connected'),
    externalAccountId: text().notNull(),
    externalAccountName: text().notNull(),
    currency: text(),
    loginAccountId: text(),
    externalUserId: text().notNull(),
    externalUserName: text(),
    scopes: text().array().notNull(),
    accessToken: text(),
    refreshToken: text(),
    accessTokenExpiresAt: instant(),
    signInEndsAt: instant(),
    tokenVersion: integer().notNull().default(1),
    refreshClaimedUntil: instant(),
    blockedUntil: instant(),
    signedOutAt: instant(),
    connectedBy: text().notNull(),
    createdAt: now(),
    closedAt: instant(),
  },
  (t) => [
    unique().on(t.workspaceId, t.id),
    uniqueIndex('connections_one_live')
      .on(t.workspaceId, t.platform)
      .where(sql`${t.status} in ('connected', 'signed_out')`),
    index().on(t.platform, t.externalUserId),
    index('connections_expiring')
      .on(t.accessTokenExpiresAt)
      .where(sql`${t.status} = 'connected'`),
    check('connections_token', sql`${t.status} <> 'connected' or ${t.accessToken} is not null`),
    check(
      'connections_wiped',
      sql`${t.status} <> 'closed' or (${t.accessToken} is null and ${t.refreshToken} is null)`,
    ),
    check(
      'connections_signed_out',
      sql`(${t.status} = 'signed_out') = (${t.signedOutAt} is not null) or ${t.status} in ('closing', 'closed')`,
    ),
  ],
);

export const connectionSignIns = pgTable(
  'connection_sign_ins',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text().notNull(),
    platform: platform().notNull(),
    status: signInStatus().notNull().default('started'),
    stateHash: text().notNull().unique(),
    codeVerifier: text(),
    returnTo: text().notNull(),
    externalUserId: text(),
    externalUserName: text(),
    scopes: text().array(),
    accessToken: text(),
    refreshToken: text(),
    accessTokenExpiresAt: instant(),
    signInEndsAt: instant(),
    connectionId: uuid(),
    createdAt: now(),
    expiresAt: instant().notNull(),
  },
  (t) => [
    index().on(t.expiresAt),
    foreignKey({
      columns: [t.workspaceId, t.connectionId],
      foreignColumns: [connections.workspaceId, connections.id],
    }),
    check(
      'connection_sign_ins_choosing',
      sql`(${t.status} = 'choosing') = (${t.accessToken} is not null)`,
    ),
  ],
);
