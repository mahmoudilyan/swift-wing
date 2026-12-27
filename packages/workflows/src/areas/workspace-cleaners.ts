import { cleanAudiences } from '../audiences/clean-audiences.ts';
import type { AreaContext } from './area-activities.ts';

export type WorkspaceCleaner = (context: AreaContext, workspaceId: string) => Promise<void>;

export const workspaceCleaners: readonly WorkspaceCleaner[] = [cleanAudiences];
