import { describeSignInProblem, platformLabels, platformSchema } from '@swift-wing/shared';
import { Button, Notice } from '@swift-wing/ui';
import { useEffect, useState } from 'react';
import { ConnectButton } from '../connect/connect-button.tsx';
import { readSignInProblem } from '../connect/sign-in-end.ts';
import type { Moments } from '../describe-time.ts';
import { useTakenParameters } from '../use-taken-parameters.ts';
import { describeReturn, findWorstNotice } from './describe-integration-notice.ts';
import { integrationsAddress } from './describe-integrations.ts';
import type { LoadedIntegrations } from './describe-integrations.ts';

const names = ['connected', 'disconnected', 'failed', 'problem'] as const;

type MessageProps = { loaded: LoadedIntegrations };

function readPlatform(value: string | undefined) {
  return platformSchema.safeParse(value).data;
}

export type IntegrationEnd = ReturnType<typeof useIntegrationEnd>;

export function useIntegrationEnd({ accounts }: LoadedIntegrations) {
  const { connected, disconnected, failed, problem } = useTakenParameters(names);
  const [hidden, setHidden] = useState<string | null>(null);
  const find = (value: string | undefined, isConnected: boolean) =>
    value === hidden
      ? undefined
      : accounts.find(
          ({ connection, platform }) =>
            platform === readPlatform(value) && (connection !== null) === isConnected,
        )?.platform;
  return {
    connected: find(connected, true),
    disconnected: find(disconnected, false),
    failed: readPlatform(failed),
    problem: readSignInProblem(problem),
    hide: () => {
      setHidden(connected ?? null);
    },
  };
}

export function IntegrationMessage({ end, loaded }: MessageProps & { end: IntegrationEnd }) {
  const { connected, disconnected, hide } = end;
  const changed = connected ?? disconnected;
  useEffect(() => {
    if (changed !== undefined) {
      document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }
  }, [changed]);

  if (connected !== undefined) {
    return (
      <Notice
        tone="done"
        title={`${platformLabels[connected]} is connected`}
        action={<Button onClick={hide}>Hide this</Button>}
      >
        {describeReturn(loaded, connected)}
      </Notice>
    );
  }
  return (
    disconnected !== undefined && (
      <Notice tone="plain" title={`${platformLabels[disconnected]} is disconnected.`}>
        {disconnected === 'linkedin'
          ? 'To remove Swiftwing there too, open Permitted services in your LinkedIn settings.'
          : undefined}
      </Notice>
    )
  );
}

type ProblemProps = MessageProps & { end: IntegrationEnd; moments: Moments };

export function IntegrationProblem({ end, loaded, moments }: ProblemProps) {
  const { connected, disconnected, failed, problem } = end;
  if (failed !== undefined) {
    return <Notice isAnnounced title={describeSignInProblem(failed, problem)} />;
  }
  const notice = findWorstNotice(loaded, moments);
  const isAnswered = connected !== undefined || notice?.platform === disconnected;
  return (
    notice !== undefined &&
    !isAnswered && (
      <Notice
        tone={notice.tone}
        title={notice.title}
        action={
          <ConnectButton platform={notice.platform} returnTo={integrationsAddress}>
            {notice.action}
          </ConnectButton>
        }
      >
        {notice.text}
      </Notice>
    )
  );
}
