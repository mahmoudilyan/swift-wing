import {
  changeAudience,
  createAudience,
  findAudienceState,
  requestAudienceSync,
} from '@swift-wing/database';
import type { ChangedAudience, SignInOwner } from '@swift-wing/database';
import { findAudienceProblems, platformLabels } from '@swift-wing/shared';
import type { AudienceInput, CreateAudience, TargetState } from '@swift-wing/shared';
import { signalAudienceRemovals, signalAudienceSyncs } from '@swift-wing/workflows/client';
import { HttpError } from '../http-error.ts';
import { noList } from '../leads/list-request.ts';
import type { AudienceOptions } from './audience-options.ts';
import { chooseDailyCheck } from './choose-daily-check.ts';

type Owner = SignInOwner;
type State = NonNullable<Awaited<ReturnType<typeof findAudienceState>>>;
type Problem = Extract<ChangedAudience, { status: 'refused' }>['problem'];

export const noAudience = 'This audience does not exist.';

function requirePermission(input: AudienceInput) {
  const [problem] = findAudienceProblems(input);
  if (problem !== undefined) {
    throw new HttpError(422, problem.message, { field: problem.field });
  }
}

function refuse(problem: Problem): never {
  if (problem === 'name_taken') {
    throw new HttpError(409, 'You already have an audience with this name.', {
      code: 'name_taken',
      field: 'name',
    });
  }
  throw new HttpError(409, `${platformLabels[problem.notConnected]} isn't connected.`, {
    code: 'not_connected',
    field: 'platforms',
  });
}

export async function addAudience(
  { access, database, findUserName, signalWithStart }: AudienceOptions,
  { workspaceId, userId }: Owner,
  { listId: sheetId, ...input }: CreateAudience,
): Promise<{ id: string; isNew: boolean }> {
  requirePermission(input);
  const created = await createAudience(database, {
    ...input,
    ...chooseDailyCheck(access.now()),
    workspaceId,
    sheetId,
    person: { userId, userName: await findUserName(userId) },
  });
  switch (created.status) {
    case 'created':
      await signalAudienceSyncs(signalWithStart, created.targetIds);
      return { id: created.audienceId, isNew: true };
    case 'repeated':
      return { id: created.audienceId, isNew: false };
    case 'list_not_found':
      throw new HttpError(404, noList);
    case 'refused':
      return refuse(created.problem);
  }
}

export async function saveAudience(
  { access, database, findUserName, signalWithStart }: AudienceOptions,
  { workspaceId, userId }: Owner,
  { audienceId, ...input }: AudienceInput & { audienceId: string },
): Promise<void> {
  requirePermission(input);
  const changed = await changeAudience(database, {
    ...input,
    workspaceId,
    audienceId,
    at: access.now(),
    person: { userId, userName: await findUserName(userId) },
  });
  if (changed.status === 'not_found') {
    throw new HttpError(404, noAudience);
  }
  if (changed.status === 'refused') {
    return refuse(changed.problem);
  }
  await Promise.all([
    signalAudienceSyncs(signalWithStart, changed.targetIds),
    signalAudienceRemovals(signalWithStart, changed.removedTargetIds),
  ]);
}

const stops: Partial<Record<TargetState, (label: string) => string>> = {
  signed_out: (label) => `${label} signed you out.`,
  disconnected: (label) => `${label} is disconnected.`,
  sample_data: () => 'Sample data is never sent to an ad platform.',
};

function findSyncProblem({ isPaused, list, targets }: State) {
  if (list === null || list.isDeleted) {
    return 'The list was deleted.';
  }
  if (isPaused) {
    return 'Resume the sync first.';
  }
  const problems = targets
    .filter(({ isRemoved }) => !isRemoved)
    .map(({ platform, state }) => stops[state]?.(platformLabels[platform]));
  return problems.includes(undefined) ? undefined : problems[0];
}

export async function syncAudience(
  { access, database, signalWithStart }: AudienceOptions,
  reference: { workspaceId: string; audienceId: string },
): Promise<void> {
  const { platformsSetUp } = access;
  const state = await findAudienceState(database, {
    ...reference,
    platformsSetUp,
    at: access.now(),
  });
  if (state === undefined || state.isDeleted) {
    throw new HttpError(404, noAudience);
  }
  const problem = findSyncProblem(state);
  if (problem !== undefined) {
    throw new HttpError(409, problem, { code: 'cannot_sync' });
  }
  const targetIds = await requestAudienceSync(database, reference);
  if (targetIds === undefined) {
    throw new HttpError(404, noAudience);
  }
  await signalAudienceSyncs(signalWithStart, targetIds);
}
