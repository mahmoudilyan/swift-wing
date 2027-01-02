import { ActivityFailure, sleep } from '@temporalio/workflow';
import type { Retried } from './audience-activity-types.ts';

export type Wait = { status: 'wait'; waitMs: number };
export type NoAnswer = { status: 'failed'; failure: 'no_answer' };
export type Patience = Retried & { waitedMs: number; silentMs: number };

const longestLimitMs = 48 * 3_600_000;
const longestSilenceMs = 24 * 3_600_000;
const noAnswer: NoAnswer = { status: 'failed', failure: 'no_answer' };

export function createPatience(): Patience {
  return { earlierWaits: 0, waitedMs: 0, silentMs: 0 };
}

function isWait(result: { status: string }): result is Wait {
  return result.status === 'wait';
}

async function callOnce<Result>(call: () => Promise<Result>): Promise<Result | NoAnswer> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ActivityFailure) {
      return noAnswer;
    }
    throw error;
  }
}

export async function repeatRequest<Result extends { status: string }>(
  call: (retried: Retried) => Promise<Result | Wait>,
  patience: Patience = createPatience(),
): Promise<Result | NoAnswer> {
  while (patience.waitedMs <= longestLimitMs && patience.silentMs < longestSilenceMs) {
    const startedAt = Date.now();
    const { earlierWaits } = patience;
    const result = await callOnce(() => call({ earlierWaits }));
    if (!isWait(result)) {
      patience.silentMs += Date.now() - startedAt;
      return result;
    }
    patience.silentMs = 0;
    patience.earlierWaits += 1;
    patience.waitedMs += result.waitMs;
    await sleep(result.waitMs);
  }
  return noAnswer;
}
