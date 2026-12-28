import type { EmailChoices, SettingsChange } from '@swift-wing/shared';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { emailChoices, workspaces } from '../schema/index.ts';

type SettingsRequest = { workspaceId: string; clerkUserId: string };

export const defaultEmailChoices: EmailChoices = {
  runFinished: false,
  runPaused: true,
  failure: true,
  lowCredits: true,
  firstVisit: true,
};

const choiceColumns = {
  runFinished: emailChoices.runFinished,
  runPaused: emailChoices.runPaused,
  failure: emailChoices.failure,
  lowCredits: emailChoices.lowCredits,
  firstVisit: emailChoices.firstVisit,
};

export async function findSettings(
  database: Pick<Database, 'select'>,
  { workspaceId, clerkUserId }: SettingsRequest,
) {
  const [found] = await database
    .select({
      name: workspaces.name,
      runLimitMicros: workspaces.defaultRunLimitMicros,
      leadLimitMicros: workspaces.defaultLeadLimitMicros,
      emails: choiceColumns,
    })
    .from(workspaces)
    .leftJoin(
      emailChoices,
      and(eq(emailChoices.workspaceId, workspaces.id), eq(emailChoices.clerkUserId, clerkUserId)),
    )
    .where(eq(workspaces.id, workspaceId));
  return found === undefined
    ? undefined
    : { ...found, emails: found.emails ?? defaultEmailChoices };
}

export async function saveSettings(
  database: Database,
  { workspaceId, clerkUserId, workspace, emails }: SettingsRequest & SettingsChange,
): Promise<void> {
  await database.transaction(async (transaction) => {
    if (workspace !== undefined) {
      await transaction
        .update(workspaces)
        .set({
          name: workspace.name,
          defaultRunLimitMicros: workspace.runLimitMicros,
          defaultLeadLimitMicros: workspace.leadLimitMicros,
        })
        .where(eq(workspaces.id, workspaceId));
    }
    if (emails !== undefined) {
      await transaction
        .insert(emailChoices)
        .values({ workspaceId, clerkUserId, ...emails })
        .onConflictDoUpdate({
          target: [emailChoices.workspaceId, emailChoices.clerkUserId],
          set: emails,
        });
    }
  });
}
