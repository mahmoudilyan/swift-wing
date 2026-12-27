import { describeRunBar, formatCredits } from '@swift-wing/shared';
import type { ListHead, RunBarDescription, RunSummary } from '@swift-wing/shared';
import { Icon, StatusBadge } from '@swift-wing/ui';
import { formatCount, formatNumber } from '../format-count.ts';
import { useList } from '../leads/list-context.tsx';
import { useWorkspaceSummary } from '../shell/workspace-summary.tsx';
import { RunActionButton } from './run-action-button.tsx';
import classes from './run-bar.module.css';

type Bar = NonNullable<ListHead['runBar']>;
type BarPartProps = { bar: Bar; description: RunBarDescription };

const countOf = (runs: readonly RunSummary[], key: 'failed' | 'found' | 'noMatch' | 'skipped') =>
  runs.reduce((total, run) => total + run[key], 0);

function sumSpent({ runs }: Bar) {
  return formatCredits(runs.reduce((total, { spentMicros }) => total + spentMicros, 0));
}

function useDescribedBar() {
  const {
    state: { head },
  } = useList();
  const { canBuyCredits } = useWorkspaceSummary();
  const bar = head.runBar;
  const description =
    bar === null ? null : describeRunBar({ ...bar, usage: head.usage, canBuyCredits });
  return bar === null || description === null ? null : { bar, description };
}

function RunTitle({ title }: { title: string }) {
  return (
    <span data-run-title="" tabIndex={-1} role="status" className={classes['title']}>
      {title}
    </span>
  );
}

function RunTrack({ bar: { doneCount, leadCount }, description: { track } }: BarPartProps) {
  if (track === null) {
    return null;
  }
  const share = track === 'full' || leadCount === 0 ? 1 : doneCount / leadCount;
  return (
    <div
      role="progressbar"
      aria-label="Leads done"
      aria-valuemin={0}
      aria-valuemax={leadCount}
      aria-valuenow={doneCount}
      aria-valuetext={`${formatNumber(doneCount)} of ${formatCount(leadCount, 'lead')}`}
      className={classes['track']}
      data-look={track}
    >
      <div style={{ width: `${share * 100}%` }} />
    </div>
  );
}

function RunResults({ runs }: { runs: readonly RunSummary[] }) {
  const skipped = countOf(runs, 'skipped');
  return (
    <div className={classes['results']}>
      <StatusBadge
        isTight
        status="done"
      >{`${formatNumber(countOf(runs, 'found'))} found`}</StatusBadge>
      <StatusBadge
        isTight
        status="none"
      >{`${formatNumber(countOf(runs, 'noMatch'))} no match`}</StatusBadge>
      <StatusBadge
        isTight
        status="failed"
      >{`${formatNumber(countOf(runs, 'failed'))} failed`}</StatusBadge>
      {skipped > 0 && (
        <StatusBadge
          isTight
          status="capped"
        >{`${formatNumber(skipped)} not looked up`}</StatusBadge>
      )}
    </div>
  );
}

export function RunBar() {
  const {
    listId,
    runs: controls,
    state: { isOutdated },
  } = useList();
  const described = useDescribedBar();
  if (described === null) {
    return null;
  }
  const { bar, description } = described;
  const { doneCount, leadCount, runs } = bar;
  return (
    <section aria-label="Run" className={classes['root']}>
      <div className={classes['progress']}>
        <span className={classes['mark']}>
          <Icon name={description.icon} size={14} isSpinning={description.icon === 'running'} />
        </span>
        <RunTitle title={description.title} />
        <RunTrack {...described} />
        <span className={classes['note']}>
          {description.showsLeads
            ? `${formatNumber(doneCount)} of ${formatCount(leadCount, 'lead')}`
            : 'Resumes by itself'}
        </span>
        {isOutdated && <span className={classes['note']}>Not up to date. Trying again.</span>}
      </div>
      <RunResults runs={runs} />
      <div className={classes['actions']}>
        <span className={classes['note']}>{`${sumSpent(bar)} used`}</span>
        {description.actions.map((action) => (
          <RunActionButton
            key={action.kind}
            action={action}
            controls={controls}
            listId={listId}
            runs={runs}
          />
        ))}
      </div>
    </section>
  );
}

function describeLine({ bar, description: { showsLeads, state, title } }: BarPartProps) {
  const { doneCount, leadCount } = bar;
  const leads = `${formatNumber(doneCount)} of ${formatNumber(leadCount)}`;
  const spent = `${sumSpent(bar)} used`;
  if (!showsLeads) {
    return { title, note: `Resumes by itself, ${spent}` };
  }
  const isLong = state === 'at_limit' || state === 'out_of_credits' || state === 'resuming';
  return isLong
    ? { title, note: `${leads}, ${spent}` }
    : { title: `${title}, ${leads}`, note: spent };
}

export function PhoneRunLine() {
  const {
    listId,
    runs: controls,
    state: { isOutdated },
  } = useList();
  const described = useDescribedBar();
  if (described === null) {
    return null;
  }
  const line = describeLine(described);
  const action = described.description.actions.at(-1);
  return (
    <section aria-label="Run" className={classes['line']}>
      <div className={classes['words']}>
        <span data-run-title="" tabIndex={-1} className={classes['title']}>
          {line.title}
        </span>
        <span className={classes['lineNote']}>
          {isOutdated ? 'Not up to date. Trying again.' : line.note}
        </span>
      </div>
      {action !== undefined && action.kind !== 'end' && (
        <RunActionButton
          action={action}
          controls={controls}
          listId={listId}
          runs={described.bar.runs}
        />
      )}
    </section>
  );
}
