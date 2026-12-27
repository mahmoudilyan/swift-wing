import { readWorkflowContext } from '@swift-wing/database';
import { findWorkflowProblems } from '@swift-wing/shared';
import type { WorkflowDefinition, WorkflowProblem } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import type { AutomationOptions } from './automation-options.ts';

export type CheckOptions = Pick<AutomationOptions, 'access' | 'database' | 'webhooks'>;

export function describeContext(
  { access, webhooks }: Omit<CheckOptions, 'database'>,
  workspaceId: string,
) {
  return {
    workspaceId,
    platformsSetUp: access.platformsSetUp,
    webhooks: {
      setUp: webhooks.signingKey !== undefined,
      allowsPrivate: webhooks.allowsPrivate,
    },
    at: access.now(),
  };
}

export async function createProblemFinder(options: CheckOptions, workspaceId: string) {
  const context = await readWorkflowContext(
    options.database,
    describeContext(options, workspaceId),
  );
  return (definition: WorkflowDefinition, isInUse: boolean) =>
    findWorkflowProblems(definition, context).filter(({ blocks }) => isInUse || blocks === 'save');
}

export function refuseProblems(problems: readonly WorkflowProblem[]): never {
  throw new HttpError(422, problems[0]?.message ?? "This workflow can't be saved.", { problems });
}

export async function requireSavable(
  options: CheckOptions,
  workspaceId: string,
  definition: WorkflowDefinition,
) {
  const findProblems = await createProblemFinder(options, workspaceId);
  const problems = findProblems(definition, false);
  if (problems.length > 0) {
    refuseProblems(problems);
  }
}
