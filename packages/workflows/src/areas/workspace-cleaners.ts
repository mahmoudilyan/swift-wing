import { purgeWorkflows } from '@swift-wing/database';
import { cleanAudiences } from '../audiences/clean-audiences.ts';
import type { AreaContext } from './area-activities.ts';

export type WorkspaceCleaner = (context: AreaContext, workspaceId: string) => Promise<void>;

export const workspaceCleaners: readonly WorkspaceCleaner[] = [
  ({ database }, workspaceId) => purgeWorkflows(database, workspaceId),
  cleanAudiences,
];
