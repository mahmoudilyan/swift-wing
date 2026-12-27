import { PlatformError, isSignedOut } from '@swift-wing/connections';
import type { SendAnswer } from '@swift-wing/database';
import { ApplicationFailure } from '@temporalio/activity';

export type Answered = Exclude<SendAnswer, { status: 'not_sent' }>;
export type Delivery =
  | { kind: 'answered'; answer: Answered }
  | {
      kind: 'no_answer';
      isUnsent: boolean;
      httpStatus?: number | undefined;
      retryAfterMs?: number | undefined;
    };

type Failure = Extract<Answered['verdict'], { kind: 'fail' }>;

export function delivered(httpStatus?: number): Delivery {
  const verdict = { kind: 'pass', outcome: 'sent' } as const;
  return {
    kind: 'answered',
    answer: { status: 'sent', verdict, ...(httpStatus === undefined ? {} : { httpStatus }) },
  };
}

export function refused(code: Failure['code'], detail?: Failure['detail']): Delivery {
  const verdict = { kind: 'fail', code, ...(detail === undefined ? {} : { detail }) } as const;
  return { kind: 'answered', answer: { status: 'refused', verdict } };
}

export function readPlatformError(
  error: unknown,
  { isRepeatable }: { isRepeatable: boolean },
): Delivery {
  if (!(error instanceof PlatformError)) {
    throw error;
  }
  if (isSignedOut(error)) {
    return refused('signed_out');
  }
  const { kind, platformCode, retryAfterMs } = error;
  if (kind === 'rate_limited' || kind === 'temporary') {
    const isUnsent = !isRepeatable || kind === 'rate_limited' || platformCode === 'not_reached';
    return { kind: 'no_answer', isUnsent, retryAfterMs };
  }
  return refused('refused');
}

const shortestPauseMs = 5000;

export function askToRepeat({ retryAfterMs = 0 }: { retryAfterMs?: number | undefined }) {
  return ApplicationFailure.create({
    message: 'The receiver did not answer yet',
    type: 'NoAnswer',
    ...(retryAfterMs > shortestPauseMs ? { nextRetryDelay: retryAfterMs } : {}),
  });
}
