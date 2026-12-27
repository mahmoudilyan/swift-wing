import { Button, PhoneAction } from '@swift-wing/ui';
import { formatNumber } from '../../format-count.ts';
import { describeCost, SendProblem } from './create-part.tsx';
import type { CreatePartProps } from './create-part.tsx';
import { describeMatchCount } from './describe-match.ts';
import type { Builder } from './use-builder.ts';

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

export function PhoneCreate({ builder, request }: CreatePartProps) {
  const { addLabel, isSending, problem, send, sendingLabel } = request;
  return (
    <PhoneAction name={describeState(builder)} value={describeShare(builder)}>
      {problem !== undefined && <SendProblem {...problem} />}
      <Button
        variant="primary"
        isWide
        disabled={!builder.isReady && !isSending}
        isBusy={isSending}
        onClick={send}
      >
        {isSending ? sendingLabel : addLabel}
      </Button>
    </PhoneAction>
  );
}
