import { ActivityFailure, sleep } from '@temporalio/workflow';
import type { Retried } from './audience-activity-types.ts';

export type Wait = { status: 'wait'; waitMs: number };
export type NoAnswer = { status: 'failed'; failure: 'no_answer' };

const longestLimitMs = 48 * 3_600_000;
const noAnswer: NoAnswer = { status: 'failed', failure: 'no_answer' };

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
): Promise<Result | NoAnswer> {
  let waitedMs = 0;
  for (let earlierWaits = 0; waitedMs <= longestLimitMs; earlierWaits += 1) {
    const result = await callOnce(() => call({ earlierWaits }));
    if (!isWait(result)) {
      return result;
    }
    waitedMs += result.waitMs;
    await sleep(result.waitMs);
  }
  return noAnswer;
}
