import { hideRowValues } from '@swift-wing/database';
import { ApplicationFailure } from '@temporalio/activity';
import type { ActivityInterceptors } from '@temporalio/worker';

function findDatabaseError(error: unknown): { hidden: unknown } | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  const hidden = hideRowValues(error);
  return hidden === error ? findDatabaseError(error.cause) : { hidden };
}

function describeHidden(hidden: unknown) {
  if (hidden instanceof Error) {
    return hidden.message === '' ? hidden.name : hidden.message;
  }
  return hidden === undefined ? 'A query failed' : JSON.stringify(hidden);
}

export function hideActivityValues(): ActivityInterceptors {
  return {
    inbound: {
      execute: async (input, next) => {
        try {
          return await next(input);
        } catch (error) {
          const found = findDatabaseError(error);
          throw found === undefined
            ? error
            : ApplicationFailure.retryable(describeHidden(found.hidden), 'DatabaseError');
        }
      },
    },
  };
}
