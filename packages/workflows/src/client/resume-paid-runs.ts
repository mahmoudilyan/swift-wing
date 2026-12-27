import { resumeRunsWithCredits } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { SignalWithStart } from './create-signaler.ts';
import { signalRun } from './signal-run.ts';

type ResumeOptions = { database: Database; now: () => Date; signalWithStart: SignalWithStart };

export function createResumePaidRuns({ database, now, signalWithStart }: ResumeOptions) {
  return async (workspaceId: string): Promise<void> => {
    const resumed = await resumeRunsWithCredits(database, { at: now(), workspaceId });
    await Promise.all(resumed.map((run) => signalRun(signalWithStart, run)));
  };
}
