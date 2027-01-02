import { findCount, platformLabels } from '@swift-wing/shared';
import type { Estimate, PlatformCount } from '@swift-wing/shared';
import { Button, MatchBar, Skeleton, VisuallyHidden } from '@swift-wing/ui';
import {
  describeEachReach,
  describeMinimums,
  describePlatformReach,
  describeReach,
} from './describe-estimate.ts';
import { findReach } from './describe-reach.ts';
import classes from './estimate-panel.module.css';
import { FormNote } from './form-part.tsx';
import { LeftOutGroups, RulesLink } from './left-out-groups.tsx';
import { ReachWithoutList } from './reach-without-list.tsx';
import type { AudienceForm } from './use-audience-form.ts';

type FormProps = { form: AudienceForm };
type Summary = { eachPlatform?: string; text?: string; title: string };

function listCounts({ ticks, values }: AudienceForm, { platforms }: Estimate) {
  const open = ticks.filter(({ status }) => status === 'open').map(({ kind }) => kind);
  return platforms
    .filter(({ platform }) => values.platforms.includes(platform))
    .map((estimate) => ({ ...findCount(estimate, open), platform: estimate.platform }));
}

function readCounted({ counting: { estimate, isCounting }, values }: AudienceForm) {
  const hasChosen = estimate?.platforms.some(({ platform }) => values.platforms.includes(platform));
  return isCounting && hasChosen !== true ? undefined : estimate;
}

function describeMissing({ closedLine, values }: AudienceForm): Summary | undefined {
  if (closedLine !== undefined) {
    return { title: closedLine };
  }
  if (values.listId === null) {
    return { title: 'No list yet', text: 'Choose a list to see how many people it can reach.' };
  }
  if (values.companyCountries?.length === 0) {
    return {
      title: 'No country yet',
      text: 'Say where your company works to see how many people can be sent.',
    };
  }
  return undefined;
}

function describeNumber(form: AudienceForm): Summary | undefined {
  const estimate = readCounted(form);
  if (estimate === undefined) {
    return undefined;
  }
  const counts = listCounts(form, estimate);
  return {
    title: describeReach(counts),
    text: describeMinimums(form.values.platforms),
    ...(counts.length > 1 && { eachPlatform: describeEachReach(counts, estimate.leadCount) }),
  };
}

function waitsForTick({ leftOut }: PlatformCount) {
  return leftOut.some(({ reason }) => reason === 'not_confirmed');
}

function Numbers({ estimate, form }: FormProps & { estimate: Estimate }) {
  const counts = listCounts(form, estimate);
  const canHaveMore = form.context.kept !== null && counts.some(waitsForTick);
  return (
    counts.length > 0 && (
      <div className={classes['bars']} aria-busy={form.counting.isCounting}>
        {counts.map((count) => (
          <MatchBar
            key={count.platform}
            name={platformLabels[count.platform]}
            {...describePlatformReach(count, estimate.leadCount)}
          />
        ))}
        {canHaveMore && (
          <FormNote>
            Anybody who was sent before and only needs your confirmation stays, so the real number
            can be higher.
          </FormNote>
        )}
        <LeftOutGroups
          counts={counts.map(({ leftOut, platform }) => ({ platform, groups: leftOut }))}
        />
      </div>
    )
  );
}

function FailedNumbers({ form: { counting } }: FormProps) {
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

function LoadingNumbers() {
  return (
    <div className={classes['bars']}>
      <Skeleton width="100%" height="2rem" />
      <Skeleton width="100%" height="2rem" />
    </div>
  );
}

function Counted({ form }: FormProps) {
  const { isCounting } = form.counting;
  const estimate = readCounted(form);
  return (
    <>
      <FailedNumbers form={form} />
      {estimate === undefined ? (
        isCounting && <LoadingNumbers />
      ) : (
        <Numbers estimate={estimate} form={form} />
      )}
    </>
  );
}

function SummaryTitle({ eachPlatform, title }: Summary) {
  return (
    <>
      <h2 className={classes['title']}>{title}</h2>
      {eachPlatform !== undefined && <VisuallyHidden>{eachPlatform}</VisuallyHidden>}
    </>
  );
}

export function EstimatePanel({ form }: FormProps) {
  const { isCounting } = form.counting;
  const missing = describeMissing(form);
  const summary = missing ?? describeNumber(form);
  const reach = findReach(form);
  return (
    <div className={classes['root']}>
      <div className={classes['summary']}>
        <div role="status" aria-busy={missing === undefined && isCounting}>
          {summary === undefined ? (
            isCounting && <p className={classes['text']}>Counting leads</p>
          ) : (
            <SummaryTitle {...summary} />
          )}
        </div>
        {summary?.text !== undefined && <p className={classes['text']}>{summary.text}</p>}
      </div>
      {form.closedLine !== undefined && <RulesLink />}
      {missing === undefined && <Counted form={form} />}
      {reach !== undefined && <ReachWithoutList country={reach.country} />}
    </div>
  );
}
