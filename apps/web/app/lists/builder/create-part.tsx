import {
  formatCreditCount,
  formatCredits,
  maximumNameLength,
  personPriceMicros,
} from '@swift-wing/shared';
import { AmountField, Button, Notice, Text, TextField } from '@swift-wing/ui';
import { TextLink } from '../../components/text-action.tsx';
import { formatNumber } from '../../format-count.ts';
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
  const each = `${formatCreditCount(personPriceMicros)} for each person.`;
  return {
    credits: formatCredits((amount ?? 0) * personPriceMicros),
    note: creditsLeft === null ? each : `${each} ${formatNumber(creditsLeft)} left.`,
  };
}

function MoreCredits() {
  return (
    useWorkspaceSummary().canBuyCredits && <TextLink to="/settings/plan">Get more credits</TextLink>
  );
}

type AmountPartProps = {
  label: string;
  value: number | null;
  error: string | undefined;
  hasTooFewCredits: boolean;
  onChange: (amount: number | null) => void;
};

function AmountPart({ hasTooFewCredits: isShort, ...field }: AmountPartProps) {
  return (
    <div className={classes['amount']}>
      <AmountField {...field} max={largestAmount} />
      {field.error !== undefined && isShort && <MoreCredits />}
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

export type CreateFormProps = {
  amount: AmountPartProps | null;
  cost: { credits: string; note: string };
  isReady: boolean;
  name: Pick<AmountPartProps, 'error'> & { value: string; onChange: (name: string) => void };
  request: Omit<NewListRequest, 'addLabel'>;
  sizeProblem: string | undefined;
  time?: string | undefined;
  hasName: boolean;
};

export function CreateForm({
  amount,
  cost,
  hasName,
  isReady,
  name,
  request,
  sizeProblem,
  time,
}: CreateFormProps) {
  return (
    <section aria-label="Create the list" className={classes['root']}>
      {request.problem !== undefined && (
        <div className={classes['wideOnly']}>
          <SendProblem {...request.problem} />
        </div>
      )}
      <div className={classes['fields']} data-wide={amount === null || undefined}>
        {hasName && (
          <div className={classes['name']}>
            <TextField
              label="List name"
              autoComplete="off"
              maxLength={maximumNameLength}
              value={name.value}
              error={name.error}
              onChange={(event) => {
                name.onChange(event.currentTarget.value);
              }}
            />
          </div>
        )}
        {amount !== null && <AmountPart {...amount} />}
      </div>
      {time !== undefined && <Text look="dense-note">{time}</Text>}
      {sizeProblem !== undefined && (
        <p role="alert" className={classes['size']}>
          {sizeProblem}
        </p>
      )}
      <div className={classes['finish']}>
        <div className={classes['cost']}>
          <Text look="control-label">{cost.credits}</Text>
          <Text look="dense-note">{cost.note}</Text>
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

export function CreatePart({ builder, request }: CreatePartProps) {
  const { amount, builder: facts, change, isReady, shownProblems, source, state } = builder;
  return (
    <CreateForm
      amount={
        source === 'people'
          ? {
              label: 'People to add',
              value: amount,
              error: shownProblems?.amount,
              hasTooFewCredits: hasTooFewCredits(amount, facts.creditsLeft),
              onChange: (typedAmount) => {
                change({ kind: 'edit', part: { typedAmount } });
              },
            }
          : null
      }
      cost={describeCost(builder)}
      hasName={facts.into === null}
      isReady={isReady}
      name={{
        value: state.name,
        error: shownProblems?.name,
        onChange: (name) => {
          change({ kind: 'edit', part: { name } });
        },
      }}
      request={request}
      sizeProblem={shownProblems?.size}
    />
  );
}
