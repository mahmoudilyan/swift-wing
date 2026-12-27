import type { Platform } from '@swift-wing/shared';
import { and, asc, eq, gt, isNotNull, isNull, lt, ne, notExists, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  audienceMembers,
  audiences,
  audienceSyncs,
  audienceTargets,
  connections,
  connectionSignIns,
} from '../schema/index.ts';

type Reader = Pick<Database, 'select'>;

export async function purgeAudiences(
  database: Pick<Database, 'delete' | 'select'>,
  { before }: { before: Date },
): Promise<void> {
  const kept = database
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .where(
      and(
        eq(audienceTargets.audienceId, audiences.id),
        isNull(audienceTargets.goneAt),
        isNotNull(audienceTargets.removeFailure),
      ),
    );
  await database.delete(audiences).where(and(lt(audiences.deletedAt, before), notExists(kept)));
  await database
    .delete(audienceTargets)
    .where(
      and(
        lt(audienceTargets.removedAt, before),
        or(isNotNull(audienceTargets.goneAt), isNull(audienceTargets.removeFailure)),
      ),
    );
}

export async function purgeAudienceSyncs(
  database: Pick<Database, 'delete'>,
  { before }: { before: Date },
): Promise<void> {
  await database
    .delete(audienceSyncs)
    .where(and(lt(audienceSyncs.startedAt, before), ne(audienceSyncs.status, 'running')));
}

export async function listWorkspaceTargets(
  database: Reader,
  workspaceId: string,
): Promise<string[]> {
  const found = await database
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .where(
      and(
        eq(audienceTargets.workspaceId, workspaceId),
        isNull(audienceTargets.goneAt),
        or(isNotNull(audienceTargets.externalAudienceId), isNotNull(audienceTargets.makeStartedAt)),
      ),
    )
    .orderBy(asc(audienceTargets.id));
  return found.map(({ id }) => id);
}

export async function listWorkspaceConnections(
  database: Reader,
  workspaceId: string,
): Promise<string[]> {
  const found = await database
    .select({ id: connections.id })
    .from(connections)
    .where(and(eq(connections.workspaceId, workspaceId), ne(connections.status, 'closed')));
  return found.map(({ id }) => id);
}

export async function findTargetConnection(
  database: Reader,
  {
    workspaceId,
    platform,
    externalAccountId,
  }: { workspaceId: string; platform: Platform; externalAccountId: string },
): Promise<string | undefined> {
  const [found] = await database
    .select({ id: connections.id })
    .from(connections)
    .where(
      and(
        eq(connections.workspaceId, workspaceId),
        eq(connections.platform, platform),
        eq(connections.externalAccountId, externalAccountId),
        eq(connections.status, 'connected'),
      ),
    );
  return found?.id;
}

const secretColumns = {
  connection_access: { table: connections, id: connections.id, value: connections.accessToken },
  connection_refresh: { table: connections, id: connections.id, value: connections.refreshToken },
  sign_in_access: {
    table: connectionSignIns,
    id: connectionSignIns.id,
    value: connectionSignIns.accessToken,
  },
  sign_in_refresh: {
    table: connectionSignIns,
    id: connectionSignIns.id,
    value: connectionSignIns.refreshToken,
  },
  sign_in_verifier: {
    table: connectionSignIns,
    id: connectionSignIns.id,
    value: connectionSignIns.codeVerifier,
  },
  member_details: {
    table: audienceMembers,
    id: audienceMembers.id,
    value: audienceMembers.details,
  },
  member_sent: {
    table: audienceMembers,
    id: audienceMembers.id,
    value: audienceMembers.sentDetails,
  },
} as const;

export type SecretKind = keyof typeof secretColumns;
export const secretKinds: readonly SecretKind[] = [
  'connection_access',
  'connection_refresh',
  'sign_in_access',
  'sign_in_refresh',
  'sign_in_verifier',
  'member_details',
  'member_sent',
];

export type StoredSecret = { id: string; workspaceId: string; ownerId: string; value: string };

export async function listSecrets(
  database: Pick<Database, 'execute'>,
  {
    kind,
    notSealedWith,
    after,
    limit,
  }: { kind: SecretKind; notSealedWith: string; after: string | null; limit: number },
): Promise<StoredSecret[]> {
  const { table, id, value } = secretColumns[kind];
  const isMember = kind === 'member_details' || kind === 'member_sent';
  const owner = isMember
    ? sql`${audienceTargets.workspaceId} as "workspaceId", ${audienceTargets.id} as "ownerId"`
    : sql`${table}.workspace_id as "workspaceId", ${id} as "ownerId"`;
  const from = isMember
    ? sql`${table} inner join ${audienceTargets} on ${audienceTargets.id} = ${audienceMembers.targetId}`
    : sql`${table}`;
  const { rows } = await database.execute<StoredSecret>(sql`
    select ${id} as "id", ${owner}, ${value} as "value" from ${from}
    where ${value} is not null and split_part(${value}, '.', 2) <> ${notSealedWith}
      and ${after === null ? sql`true` : gt(id, after)}
    order by ${id} limit ${limit}`);
  return rows;
}

export async function replaceSecret(
  database: Pick<Database, 'execute'>,
  { kind, id, from, to }: { kind: SecretKind; id: string; from: string; to: string },
): Promise<void> {
  const { table, id: idColumn, value } = secretColumns[kind];
  await database.execute(
    sql`update ${table} set ${sql.identifier(readColumnName(kind))} = ${to}
      where ${idColumn} = ${id} and ${value} = ${from}`,
  );
}

function readColumnName(kind: SecretKind) {
  const names: Record<SecretKind, string> = {
    connection_access: 'access_token',
    connection_refresh: 'refresh_token',
    sign_in_access: 'access_token',
    sign_in_refresh: 'refresh_token',
    sign_in_verifier: 'code_verifier',
    member_details: 'details',
    member_sent: 'sent_details',
  };
  return names[kind];
}
