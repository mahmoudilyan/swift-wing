import type { AreaContext } from './area-activities.ts';

export type WorkspaceCleaner = (context: AreaContext, workspaceId: string) => Promise<void>;

export const workspaceCleaners: readonly WorkspaceCleaner[] = [];
