import type { AccountAccess } from '@swift-wing/connections';
import { saveExternalAudience, startMaking } from '@swift-wing/database';
import type { AudienceActivities, PlatformProblem } from './audience-activity-types.ts';
import {
  callPlatform,
  findOpenTarget,
  isAwake,
  isTemporary,
  mayAddPeople,
} from './audience-tools.ts';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';

type Request = Parameters<AudienceActivities['ensureAudience']>[0];
type Ensured = Awaited<ReturnType<AudienceActivities['ensureAudience']>>;

const linkedinSettleMs = 5000;

function call<Result>(
  tools: AudienceTools,
  { connectionId }: OpenTarget,
  { earlierWaits }: Request,
  send: (account: AccountAccess) => Promise<Result>,
) {
  return callPlatform(tools, { connectionId, earlierWaits }, send);
}

async function findOrMake(tools: AudienceTools, target: OpenTarget, request: Request) {
  const { adapter, audience, id: reference, makeStartedAt } = target;
  if (makeStartedAt !== null) {
    const found = await call(tools, target, request, (account) =>
      adapter.findAudience({ ...account, reference }),
    );
    if (found.status !== 'answered' || found.answer !== undefined) {
      return found;
    }
  }
  return call(tools, target, request, (account) =>
    adapter.createAudience({ ...account, reference, name: audience.name }),
  );
}

async function takeBack(
  tools: AudienceTools,
  target: OpenTarget,
  request: Request,
  audienceId: string,
) {
  const result = await call(tools, target, request, (account) =>
    target.adapter.deleteAudience({ ...account, audienceId }),
  );
  if (result.status !== 'answered') {
    tools.log('warn', 'An audience that is no longer needed was not deleted', {
      targetId: target.id,
    });
  }
}

async function makeAudience(
  tools: AudienceTools,
  target: OpenTarget,
  request: Request,
): Promise<Ensured> {
  const { targetId, syncId } = request;
  const { access, database } = tools;
  if (!(await startMaking(database, { targetId, syncId, at: access.now() }))) {
    return { status: 'stopped' };
  }
  const made = await findOrMake(tools, target, request);
  if (made.status !== 'answered') {
    return made;
  }
  if (made.answer === undefined) {
    return { status: 'missing' };
  }
  const isSaved = await saveExternalAudience(database, {
    targetId,
    syncId,
    externalAudienceId: made.answer,
    externalName: target.audience.name,
  });
  if (!isSaved) {
    await takeBack(tools, target, request, made.answer);
    return { status: 'stopped' };
  }
  return { status: 'ready', settleMs: target.platform === 'linkedin' ? linkedinSettleMs : 0 };
}

async function tryToRename(
  tools: AudienceTools,
  target: OpenTarget,
  request: Request,
  audienceId: string,
) {
  const { adapter, audience } = target;
  try {
    return await call(tools, target, request, (account) =>
      adapter.renameAudience({ ...account, audienceId, name: audience.name }),
    );
  } catch (error) {
    if (isTemporary(error)) {
      return { status: 'no_answer' as const };
    }
    throw error;
  }
}

async function renameAudience(
  tools: AudienceTools,
  target: OpenTarget & { externalAudienceId: string },
  request: Request,
): Promise<PlatformProblem | undefined> {
  const { audience, externalAudienceId } = target;
  const result = await tryToRename(tools, target, request, externalAudienceId);
  if (result.status === 'answered') {
    const { targetId, syncId } = request;
    await saveExternalAudience(tools.database, {
      targetId,
      syncId,
      externalAudienceId,
      externalName: audience.name,
    });
    return undefined;
  }
  tools.log('warn', 'An audience was not renamed', { targetId: target.id, reason: result.status });
  return result.status === 'missing' ? result : undefined;
}

export function createEnsureAudience(tools: AudienceTools): AudienceActivities['ensureAudience'] {
  return async (request) => {
    const target = await findOpenTarget(tools, request.targetId);
    if (target === undefined || !isAwake(target)) {
      return { status: 'stopped' };
    }
    const { externalAudienceId, externalName, audience } = target;
    if (externalAudienceId === null) {
      return (await mayAddPeople(tools, target))
        ? makeAudience(tools, target, request)
        : { status: 'ready', settleMs: 0 };
    }
    const problem =
      externalName === audience.name
        ? undefined
        : await renameAudience(tools, { ...target, externalAudienceId }, request);
    return problem ?? { status: 'ready', settleMs: 0 };
  };
}
