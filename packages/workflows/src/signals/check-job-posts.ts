import { randomUUID } from 'node:crypto';
import {
  claimSignalChecks,
  finishSignalCheck,
  hideRowValues,
  releaseSignalChecks,
} from '@swift-wing/database';
import { dayMs } from '@swift-wing/shared';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { nudgeAutomations } from '../automations/signal-automations.ts';
import type { JobSourceContext } from './job-source-activities.ts';
import { createJobReader, jobClaimLastsMs, openPeriod } from './read-job-posts.ts';
import type { JobCheck } from './read-job-posts.ts';

export type CheckJobPostsOptions = JobSourceContext & Pick<AreaContext, 'signalWithStart'>;

const checkedAtOnce = 3;
const checkingMs = 35_000;
const retryAfterErrorMs = 60 * 60_000;

export function createCheckJobPosts(options: CheckJobPostsOptions): Job {
  const { database, log, now, signalWithStart } = options;
  const takeStep = createJobReader(options);

  async function release({ claimId, signalId }: JobCheck, retryAt?: Date) {
    await releaseSignalChecks(database, {
      ...{ claimId, signalIds: [signalId] },
      ...(retryAt === undefined ? {} : { retryAt }),
    });
  }

  async function readSignal(check: JobCheck, endsAt: number) {
    const { claimId, signalId } = check;
    let step = openPeriod(check);
    let readUntil = check.from;
    while (step.status === 'go_on' && Date.now() < endsAt) {
      readUntil = new Date(step.progress.to);
      step = await takeStep(check, step.progress);
    }
    if (step.status === 'finished') {
      const at = now();
      const nextCheckAt = new Date(at.getTime() + dayMs);
      await finishSignalCheck(database, { claimId, signalId, readUntil, nextCheckAt, at });
    } else {
      await release(check, step.status === 'postponed' ? step.retryAt : undefined);
    }
  }

  async function checkInTurn(endsAt: number, noteStarted: () => void) {
    while (Date.now() < endsAt) {
      const claimId = randomUUID();
      const at = now();
      const [claim] = await claimSignalChecks(database, {
        ...{ kind: 'job_posted', at, claimId, limit: 1 },
        until: new Date(at.getTime() + jobClaimLastsMs),
      });
      if (claim?.settings.kind !== 'job_posted') {
        return;
      }
      const check = { ...claim, claimId, settings: claim.settings, noteStarted };
      try {
        await readSignal(check, endsAt);
      } catch (error) {
        const { signalId } = claim;
        log('error', 'The job posts of a signal could not be read', {
          ...{ signalId, reason: hideRowValues(error) },
        });
        await release(check, new Date(now().getTime() + retryAfterErrorMs));
      }
    }
  }

  return async () => {
    const endsAt = Date.now() + checkingMs;
    let started = 0;
    const noteStarted = () => {
      started += 1;
    };
    const turns = Array.from({ length: checkedAtOnce }, () => checkInTurn(endsAt, noteStarted));
    try {
      await Promise.all(turns);
    } finally {
      if (started > 0) {
        await nudgeAutomations(signalWithStart);
      }
    }
  };
}
