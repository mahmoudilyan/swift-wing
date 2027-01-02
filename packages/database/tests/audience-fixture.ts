import { randomUUID } from 'node:crypto';
import type { Database } from '../src/create-database.ts';
import { createSheet, ensureWorkspace } from '../src/index.ts';
import {
  audiencePermissions,
  audiences,
  audienceTargets,
  connections,
} from '../src/schema/index.ts';
import { takeFirst } from './take-first.ts';

export function newConnection(workspaceId: string): typeof connections.$inferInsert {
  return {
    workspaceId,
    platform: 'linkedin',
    externalAccountId: '5001',
    externalAccountName: 'Kestrel Robotics',
    externalUserId: 'member',
    scopes: ['rw_dmp_segments'],
    accessToken: 'ciphertext',
    connectedBy: 'user_1',
  };
}

export function newAudience(
  workspaceId: string,
  sheetId: string | null = null,
): typeof audiences.$inferInsert {
  return {
    workspaceId,
    sheetId,
    requestId: randomUUID(),
    name: `Buyers ${randomUUID()}`,
    matchesName: false,
    matchesEmail: true,
    matchesPhone: false,
    dailyMinute: 360,
    nextCheckAt: new Date(),
    createdBy: 'user_1',
    createdByName: 'Ada',
  };
}

export async function createAudience(
  database: Database,
  workspaceId: string,
  sheetId: string | null = null,
) {
  const audience = takeFirst(
    await database
      .insert(audiences)
      .values(newAudience(workspaceId, sheetId))
      .returning({ id: audiences.id }),
  );
  const target = takeFirst(
    await database
      .insert(audienceTargets)
      .values({
        workspaceId,
        audienceId: audience.id,
        platform: 'linkedin',
        externalAccountId: '5001',
      })
      .returning({ id: audienceTargets.id }),
  );
  return { audienceId: audience.id, targetId: target.id };
}

export async function createLinkedAudience(database: Database) {
  const workspaceId = await ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: null,
  });
  const sheetId = await createSheet(database, { workspaceId, name: 'Buyers' });
  await database.insert(connections).values(newConnection(workspaceId));
  const audience = await createAudience(database, workspaceId, sheetId);
  await database.insert(audiencePermissions).values({
    workspaceId,
    audienceId: audience.audienceId,
    audienceName: 'Buyers',
    kind: 'us_notice',
    wording: 'Our privacy notice says so',
    platforms: ['linkedin'],
    matchedBy: ['email'],
    givenBy: 'user_1',
    givenByName: 'Ada',
  });
  return { workspaceId, sheetId, ...audience };
}
