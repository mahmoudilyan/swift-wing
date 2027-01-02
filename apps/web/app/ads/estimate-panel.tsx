import { platformLabels } from '@swift-wing/shared';
import type { Estimate } from '@swift-wing/shared';
import { Button, MatchBar, Skeleton } from '@swift-wing/ui';
import { AdviceCard } from './advice-card.tsx';
import {
  buildEmailAddress,
  describeEmailAdvice,
  describeMinimums,
  describePlatformReach,
  describeReach,
} from './describe-estimate.ts';
import classes from './estimate-panel.module.css';
import type { AudienceForm } from './use-audience-form.ts';

function NoNumbers({ children, title }: { children: string; title: string }) {
  return (
    <div className={classes['root']}>
      <div className={classes['summary']}>
        <h2 className={classes['title']}>{title}</h2>
        <p className={classes['text']}>{children}</p>
      </div>
    </div>
  );
}

type NumbersProps = { estimate: Estimate; form: AudienceForm };

function Numbers({ estimate, form }: NumbersProps) {
  const { counting, values } = form;
  const shown = estimate.platforms.filter(({ platform }) => values.platforms.includes(platform));
  return (
    <>
      <div className={classes['summary']}>
        <div role="status" aria-busy={counting.isCounting}>
          <h2 className={classes['title']}>{describeReach(shown)}</h2>
        </div>
        <p className={classes['text']}>{describeMinimums(values.platforms)}</p>
      </div>
      {shown.length > 0 && (
        <div className={classes['bars']} aria-busy={counting.isCounting}>
          {shown.map((reach) => (
            <MatchBar
              key={reach.platform}
              name={platformLabels[reach.platform]}
              {...describePlatformReach(reach, estimate.leadCount)}
            />
          ))}
        </div>
      )}
    </>
  );
}

function EmailAdvice({ estimate, form }: NumbersProps) {
  const { accounts, values } = form;
  const usesMeta =
    values.platforms.includes('meta') ||
    accounts.some(({ account, platform }) => platform === 'meta' && account.state === 'connected');
  const advice = usesMeta ? describeEmailAdvice(estimate) : undefined;
  return (
    advice !== undefined &&
    values.listId !== null && (
      <AdviceCard
        action="Find emails first"
        to={buildEmailAddress(values.listId, estimate.findEmails?.columnId ?? null)}
      >
        {advice}
      </AdviceCard>
    )
  );
}

function LoadingNumbers() {
  return (
    <div role="status" aria-label="Counting leads" className={classes['bars']}>
      <Skeleton width="60%" height="1.5rem" />
      <Skeleton width="100%" height="2rem" />
      <Skeleton width="100%" height="2rem" />
    </div>
  );
}

function FailedNumbers({ form: { counting } }: { form: AudienceForm }) {
  return (
    counting.error !== undefined && (
      <div className={classes['failed']}>
        <p role="alert" className={classes['failedWords']}>
          {counting.error}
        </p>
        <Button onClick={counting.retry}>Try again</Button>
      </div>
    )
  );
}

export function EstimatePanel({ form }: { form: AudienceForm }) {
  const { counting, values } = form;
  const { estimate, isCounting } = counting;
  if (values.listId === null && form.context.kept === null) {
    return (
      <NoNumbers title="No list yet">Choose a list to see how many people it can reach.</NoNumbers>
    );
  }
  if (values.companyCountries?.length === 0) {
    return (
      <NoNumbers title="No country yet">
        Say where your company works to see how many people can be sent.
      </NoNumbers>
    );
  }
  return (
    <div className={classes['root']}>
      <FailedNumbers form={form} />
      {estimate === undefined ? (
        isCounting && <LoadingNumbers />
      ) : (
        <>
          <Numbers estimate={estimate} form={form} />
          <EmailAdvice estimate={estimate} form={form} />
        </>
      )}
    </div>
  );
}
