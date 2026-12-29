import { findStep } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { workflows, workflowStepResults, workflowVersions } from '../schema/index.ts';
import { lockEnrollment } from './automation-steps.ts';

export async function lockResult(transaction: Transaction, stepResultId: string) {
  const [owner] = await transaction
    .select({ enrollmentId: workflowStepResults.enrollmentId })
    .from(workflowStepResults)
    .where(eq(workflowStepResults.id, stepResultId));
  const enrollment = owner && (await lockEnrollment(transaction, owner.enrollmentId));
  if (enrollment?.status !== 'active') {
    return undefined;
  }
  const [result] = await transaction
    .select()
    .from(workflowStepResults)
    .where(eq(workflowStepResults.id, stepResultId))
    .for('no key update');
  const [version] = await transaction
    .select({ definition: workflowVersions.definition, name: workflows.name })
    .from(workflowVersions)
    .innerJoin(workflows, eq(workflows.id, workflowVersions.workflowId))
    .where(eq(workflowVersions.id, enrollment.versionId));
  if (result?.status !== 'open' || version === undefined) {
    return undefined;
  }
  const step = findStep(version.definition, result.stepId);
  return step === undefined ? undefined : { ...version, enrollment, result, step };
}

export type LockedResult = NonNullable<Awaited<ReturnType<typeof lockResult>>>;
