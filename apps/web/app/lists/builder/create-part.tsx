import {
  formatCreditCount,
  formatCredits,
  maximumNameLength,
  personPriceMicros,
  toolCompanyPriceMicros,
} from '@swift-wing/shared';
import { AmountField, Button, Notice, Text, TextField } from '@swift-wing/ui';
import { TextLink } from '../../components/text-action.tsx';
import { formatNumber } from '../../format-count.ts';
import { useWorkspaceSummary } from '../../shell/workspace-summary.tsx';
import { hasTooFewCredits, hasTooFewForCompanies } from './check-new-list.ts';
import classes from './create-part.module.css';
import type { NewListRequest } from './use-new-list.ts';
import type { Builder } from './use-builder.ts';

const largestAmount = 9_999_999;
const companiesNote =
  'Each company you look in counts, also when nobody there fits. When enough people are found, the other companies are not looked in and cost nothing.';

export type CreatePartProps = { builder: Builder; request: NewListRequest };

function describeCompanyCost({ amount, builder, companies }: Builder) {
  const micros = (amount ?? 0) * personPriceMicros + (companies ?? 0) * toolCompanyPriceMicros;
  const each = `${formatCredits(toolCompanyPriceMicros)} for each company, ${formatCreditCount(personPriceMicros)} for each person.`;
  const { creditsLeft } = builder;
  return {
    credits: `At most ${formatCredits(micros)}`,
    note: creditsLeft === null ? each : `${each} ${formatNumber(creditsLeft)} left.`,
  };
}

export function describeCost(facts: Builder) {
  const { amount, builder, companies, isReady, source } = facts;
  if (source === 'leads') {
    return isReady
      ? { credits: 'No credits', note: 'These leads are already yours.' }
      : { credits: 'No credits', note: 'There is nobody to add yet.' };
  }
  if (!isReady) {
    return { credits: 'No credits', note: 'There is nobody to add yet.' };
  }
  if (companies !== null) {
    return describeCompanyCost(facts);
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
  amounts: readonly AmountPartProps[];
  cost: { credits: string; note: string };
  isReady: boolean;
  name: Pick<AmountPartProps, 'error'> & { value: string; onChange: (name: string) => void };
  request: Omit<NewListRequest, 'addLabel'>;
  sizeProblem: string | undefined;
  note?: string | undefined;
  hasName: boolean;
};

export function CreateForm({
  amounts,
  cost,
  hasName,
  isReady,
  name,
  note,
  request,
  sizeProblem,
}: CreateFormProps) {
  return (
    <section aria-label="Create the list" className={classes['root']}>
      {request.problem !== undefined && (
        <div className={classes['wideOnly']}>
          <SendProblem {...request.problem} />
        </div>
      )}
      <div className={classes['fields']} data-wide={amounts.length === 0 || undefined}>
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
        {amounts.map((amount) => (
          <AmountPart key={amount.label} {...amount} />
        ))}
      </div>
      {note !== undefined && <Text look="dense-note">{note}</Text>}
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

function listAmounts(builder: Builder): AmountPartProps[] {
  const { amount, builder: facts, change, companies, shownProblems, source } = builder;
  const { creditsLeft } = facts;
  const people = {
    label: 'People to add',
    value: amount,
    error: shownProblems?.amount,
    hasTooFewCredits: hasTooFewCredits(amount, creditsLeft, companies),
    onChange: (typedAmount: number | null) => {
      change({ kind: 'edit', part: { typedAmount } });
    },
  };
  const places = {
    label: 'Companies to look in',
    value: companies,
    error: shownProblems?.companies,
    hasTooFewCredits: hasTooFewForCompanies(companies, creditsLeft),
    onChange: (typedCompanies: number | null) => {
      change({ kind: 'edit', part: { typedCompanies } });
    },
  };
  if (source === 'leads') {
    return [];
  }
  return builder.match?.companyCount == null ? [people] : [places, people];
}

export function CreatePart({ builder, request }: CreatePartProps) {
  const { builder: facts, change, isReady, match, shownProblems, state } = builder;
  return (
    <CreateForm
      amounts={listAmounts(builder)}
      note={(match?.companyCount ?? 0) > 0 ? companiesNote : undefined}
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
