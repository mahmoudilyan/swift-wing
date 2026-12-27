import { maximumNameLength } from '@swift-wing/shared';
import { AmountField, Button, Notice, Text, TextField } from '@swift-wing/ui';
import { TextLink } from '../../components/text-action.tsx';
import { formatCount, formatNumber } from '../../format-count.ts';
import { useWorkspaceSummary } from '../../shell/workspace-summary.tsx';
import { hasTooFewCredits } from './check-new-list.ts';
import classes from './create-part.module.css';
import type { NewListRequest } from './use-new-list.ts';
import type { Builder } from './use-builder.ts';

const largestAmount = 9_999_999;

export type CreatePartProps = { builder: Builder; request: NewListRequest };

export function describeCost({ amount, builder, isReady, source }: Builder) {
  if (source === 'leads') {
    return isReady
      ? { credits: 'No credits', note: 'These leads are already yours.' }
      : { credits: 'No credits', note: 'There is nobody to add yet.' };
  }
  if (!isReady) {
    return { credits: 'No credits', note: 'There is nobody to add yet.' };
  }
  const { creditsLeft } = builder;
  return {
    credits: formatCount(amount ?? 0, 'credit'),
    note:
      creditsLeft === null
        ? '1 for each person.'
        : `1 for each person. ${formatNumber(creditsLeft)} left.`,
  };
}

function MoreCredits() {
  return (
    useWorkspaceSummary().canBuyCredits && <TextLink to="/settings/plan">Get more credits</TextLink>
  );
}

function AmountPart({ builder: { amount, builder, change, shownProblems } }: { builder: Builder }) {
  const error = shownProblems?.amount;
  return (
    <div className={classes['amount']}>
      <AmountField
        label="People to add"
        max={largestAmount}
        value={amount}
        error={error}
        onChange={(typedAmount) => {
          change({ kind: 'edit', part: { typedAmount } });
        }}
      />
      {error !== undefined && hasTooFewCredits(amount, builder.creditsLeft) && <MoreCredits />}
    </div>
  );
}

export function SendProblem({ error, code }: { error: string; code: string | undefined }) {
  return (
    <div className={classes['problem']}>
      <Notice
        isAnnounced
        title={error}
        action={code === 'not_enough_credits' ? <MoreCredits /> : undefined}
      />
    </div>
  );
}

export function CreatePart({ builder, request }: CreatePartProps) {
  const { builder: facts, change, isReady, shownProblems, source, state } = builder;
  const { credits, note } = describeCost(builder);
  return (
    <section aria-label="Create the list" className={classes['root']}>
      {request.problem !== undefined && (
        <div className={classes['wideOnly']}>
          <SendProblem {...request.problem} />
        </div>
      )}
      <div className={classes['fields']} data-wide={source === 'leads' || undefined}>
        {facts.into === null && (
          <div className={classes['name']}>
            <TextField
              label="List name"
              autoComplete="off"
              maxLength={maximumNameLength}
              value={state.name}
              error={shownProblems?.name}
              onChange={(event) => {
                change({ kind: 'edit', part: { name: event.currentTarget.value } });
              }}
            />
          </div>
        )}
        {source === 'people' && <AmountPart builder={builder} />}
      </div>
      {shownProblems?.size !== undefined && (
        <p role="alert" className={classes['size']}>
          {shownProblems.size}
        </p>
      )}
      <div className={classes['finish']}>
        <div className={classes['cost']}>
          <Text look="control-label">{credits}</Text>
          <Text look="dense-note">{note}</Text>
        </div>
        <Button
          variant="primary"
          disabled={!isReady && !request.isSending}
          isBusy={request.isSending}
          onClick={request.send}
        >
          {request.label}
        </Button>
      </div>
    </section>
  );
}
