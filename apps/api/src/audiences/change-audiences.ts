import {
  changeAudience,
  createAudience,
  findAudienceState,
  requestAudienceSync,
} from '@swift-wing/database';
import type { ChangedAudience, SignInOwner } from '@swift-wing/database';
import { countriesMissing, findAudienceProblems, platformLabels } from '@swift-wing/shared';
import type { AudienceInput, CreateAudience, TargetState } from '@swift-wing/shared';
import { signalAudienceRemovals, signalAudienceSyncs } from '@swift-wing/workflows/client';
import { HttpError } from '../http-error.ts';
import { noList } from '../leads/list-request.ts';
import { describeStoredCountries } from '../settings/describe-stored-countries.ts';
import type { AudienceOptions } from './audience-options.ts';
import { chooseDailyCheck } from './choose-daily-check.ts';

type Owner = SignInOwner & { isAdmin: boolean };
type State = NonNullable<Awaited<ReturnType<typeof findAudienceState>>>;
type Problem = Extract<ChangedAudience, { status: 'refused' }>['problem'];

export const noAudience = 'This audience does not exist.';

function requireChoices(input: AudienceInput) {
  const [problem] = findAudienceProblems(input);
  if (problem !== undefined) {
    throw new HttpError(422, problem.message, { field: problem.field });
  }
}

function refuseCountries(stored: readonly string[], isAdmin: boolean): never {
  const change = isAdmin
    ? 'You can change the countries in the settings.'
    : 'Only an admin can change the countries, in the settings.';
  throw new HttpError(
    isAdmin ? 409 : 403,
    `${describeStoredCountries(stored)} Look at the numbers again, then save. ${change}`,
    { code: isAdmin ? 'countries_stored' : 'admin_only' },
  );
}

function refuse(problem: Problem, isAdmin: boolean): never {
  if (problem === 'countries_missing') {
    throw new HttpError(422, countriesMissing, { field: 'companyCountries' });
  }
  if (problem === 'name_taken') {
    throw new HttpError(409, 'You already have an audience with this name.', {
      code: 'name_taken',
      field: 'name',
    });
  }
  if ('storedCountries' in problem) {
    return refuseCountries(problem.storedCountries, isAdmin);
  }
  throw new HttpError(409, `${platformLabels[problem.notConnected]} isn't connected.`, {
    code: 'not_connected',
    field: 'platforms',
  });
}

export async function addAudience(
  { access, database, findUserName, signalWithStart }: AudienceOptions,
  { isAdmin, workspaceId, userId }: Owner,
  { listId: sheetId, ...input }: CreateAudience,
): Promise<{ id: string; isNew: boolean }> {
  requireChoices(input);
  const at = access.now();
  const created = await createAudience(database, {
    ...input,
    ...chooseDailyCheck(at),
    at,
    workspaceId,
    sheetId,
    person: { userId, userName: await findUserName(userId) },
  });
  switch (created.status) {
    case 'created':
      await signalAudienceSyncs(signalWithStart, created.targetIds);
      return { id: created.audienceId, isNew: true };
    case 'repeated':
      await signalAudienceSyncs(signalWithStart, created.targetIds);
      return { id: created.audienceId, isNew: false };
    case 'list_not_found':
      throw new HttpError(404, noList);
    case 'refused':
      return refuse(created.problem, isAdmin);
  }
}

export async function saveAudience(
  { access, database, findUserName, signalWithStart }: AudienceOptions,
  { isAdmin, workspaceId, userId }: Owner,
  { audienceId, ...input }: AudienceInput & { audienceId: string },
): Promise<void> {
  requireChoices(input);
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
    return refuse(changed.problem, isAdmin);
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
