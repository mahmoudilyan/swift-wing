import { describeSignInProblem, platformLabels, platformSchema } from '@swift-wing/shared';
import { Notice, VisuallyHidden } from '@swift-wing/ui';
import { useEffect } from 'react';
import { useTakenParameters } from '../use-taken-parameters.ts';
import { readSignInProblem } from './sign-in-end.ts';

const names = ['connected', 'failed', 'problem'] as const;

function findName(platform: string | undefined) {
  return platformSchema.safeParse(platform).data;
}

export function ConnectMessages() {
  const { connected, failed, problem } = useTakenParameters(names);
  const connectedPlatform = findName(connected);
  const failedPlatform = findName(failed);

  useEffect(() => {
    if (connectedPlatform !== undefined) {
      document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }
  }, [connectedPlatform]);

  return (
    <>
      <VisuallyHidden role="status">
        {connectedPlatform !== undefined && `${platformLabels[connectedPlatform]} is connected`}
      </VisuallyHidden>
      {failedPlatform !== undefined && (
        <Notice
          isAnnounced
          title={describeSignInProblem(failedPlatform, readSignInProblem(problem))}
        />
      )}
    </>
  );
}
