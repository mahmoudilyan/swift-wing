import { Button, PhoneAction } from '@swift-wing/ui';
import { formatNumber } from '../../format-count.ts';
import { describeCost, SendProblem } from './create-part.tsx';
import type { CreatePartProps } from './create-part.tsx';
import { describeMatchCount } from './describe-match.ts';
import type { Builder } from './use-builder.ts';
import type { NewListRequest } from './use-new-list.ts';

function describeState({ matchState, source }: Pick<Builder, 'matchState' | 'source'>) {
  switch (matchState.phase) {
    case 'settled':
      return describeMatchCount(matchState.match, source);
    case 'counting':
      return 'Counting';
    default:
      return 'No matches yet';
  }
}

function describeShare(builder: Builder) {
  const { creditsLeft } = builder.builder;
  const { credits } = describeCost(builder);
  return builder.source === 'people' && builder.isReady && creditsLeft !== null
    ? `${credits} of ${formatNumber(creditsLeft)}`
    : credits;
}

type PhoneCreateBarProps = {
  isReady: boolean;
  request: NewListRequest;
  share: string;
  state: string;
};

export function PhoneCreateBar({ isReady, request, share, state }: PhoneCreateBarProps) {
  const { addLabel, isSending, problem, send, sendingLabel } = request;
  return (
    <PhoneAction name={state} value={share}>
      {problem !== undefined && <SendProblem {...problem} />}
      <Button
        variant="primary"
        isWide
        disabled={!isReady && !isSending}
        isBusy={isSending}
        onClick={send}
      >
        {isSending ? sendingLabel : addLabel}
      </Button>
    </PhoneAction>
  );
}

export function PhoneCreate({ builder, request }: CreatePartProps) {
  return (
    <PhoneCreateBar
      isReady={builder.isReady}
      request={request}
      share={describeShare(builder)}
      state={describeState(builder)}
    />
  );
}
