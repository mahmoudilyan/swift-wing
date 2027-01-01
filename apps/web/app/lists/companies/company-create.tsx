import { formatCreditCount, formatCredits } from '@swift-wing/shared';
import { CreateForm } from '../builder/create-part.tsx';
import { PhoneCreateBar } from '../builder/phone-create.tsx';
import type { NewListRequest } from '../builder/use-new-list.ts';
import { formatNumber } from '../../format-count.ts';
import { describeCheckTime, describeMatchCount, hasTooFewCredits } from './describe-companies.ts';
import type { CompanyBuilder } from './use-company-builder.ts';

export type CompanyCreateProps = { builder: CompanyBuilder; request: NewListRequest };

function describeCost({ amount, facts, isReady, priceMicros }: CompanyBuilder) {
  if (!isReady) {
    return { credits: 'No credits', note: 'There is nothing to add yet.' };
  }
  const each = `${formatCreditCount(priceMicros)} for each company that is added.`;
  return {
    credits: formatCredits((amount ?? 0) * priceMicros),
    note: facts.creditsLeft === null ? each : `${each} ${formatNumber(facts.creditsLeft)} left.`,
  };
}

export function CompanyCreate({ builder, request }: CompanyCreateProps) {
  const { amount, change, facts, isReady, name, priceMicros, query, shownProblems } = builder;
  const { creditsLeft } = facts;
  return (
    <CreateForm
      amounts={[
        {
          label: 'Companies to add',
          value: amount,
          error: shownProblems?.amount,
          hasTooFewCredits: hasTooFewCredits(amount, { creditsLeft, priceMicros }),
          onChange: (typedAmount) => {
            change({ typedAmount });
          },
        },
      ]}
      cost={describeCost(builder)}
      hasName={facts.into === null}
      isReady={isReady}
      name={{
        value: name,
        error: shownProblems?.name,
        onChange: (typed) => {
          change({ name: typed });
        },
      }}
      request={request}
      sizeProblem={undefined}
      note={
        isReady ? describeCheckTime(query, { amount, storeSeconds: facts.storeSeconds }) : undefined
      }
    />
  );
}

function describeState({ matchState, total }: CompanyBuilder) {
  if (matchState.phase === 'counting') {
    return 'Counting';
  }
  return matchState.phase === 'settled' && total !== null
    ? describeMatchCount(total)
    : 'No matches yet';
}

export function CompanyPhoneCreate({ builder, request }: CompanyCreateProps) {
  const { creditsLeft } = builder.facts;
  const { credits } = describeCost(builder);
  return (
    <PhoneCreateBar
      isReady={builder.isReady}
      request={request}
      share={
        builder.isReady && creditsLeft !== null
          ? `${credits} of ${formatNumber(creditsLeft)}`
          : credits
      }
      state={describeState(builder)}
    />
  );
}
