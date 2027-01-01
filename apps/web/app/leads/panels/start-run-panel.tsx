import {
  formatCreditCount,
  formatCredits,
  maximumRunLimitMicros,
  microsPerCredit,
  minimumRunLimitMicros,
  toCredits,
  toMicros,
} from '@swift-wing/shared';
import type { ListColumn, RunEstimate, RunGroups, Usage } from '@swift-wing/shared';
import {
  AmountField,
  Button,
  ChoiceRow,
  FactList,
  FactRow,
  Notice,
  PanelSection,
  SelectField,
  SidePanel,
} from '@swift-wing/ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { TextLink } from '../../components/text-action.tsx';
import { formatCount, formatNumber } from '../../format-count.ts';
import { focusRunTitle } from '../../runs/focus-run-title.ts';
import { useWorkspaceSummary } from '../../shell/workspace-summary.tsx';
import { useList } from '../list-context.tsx';
import { sendListCommand } from '../store/list-api.ts';
import { describeWithoutAnswer } from './describe-options.ts';
import { listScopes, writeScope } from './describe-scope.ts';
import classes from './panel.module.css';
import { useClosing } from './use-closing.ts';
import { useEstimate } from './use-estimate.ts';

const usualGroups: RunGroups = { failed: true, notFound: false, found: false, typed: false };

const groups = [
  { key: 'failed', label: 'Failed last time' },
  { key: 'notFound', label: 'No match' },
  { key: 'found', label: 'Found' },
  { key: 'typed', label: 'Filled in without a lookup' },
] as const;

function useScope(column: ListColumn) {
  const { selectedCount, selection, state, view } = useList();
  const [searchParams] = useSearchParams();
  const [wanted, setWanted] = useState(searchParams.get('scope'));
  const { failedCount } = column;
  const { leadCount } = state.head;
  const scopes = listScopes({
    failedCount,
    leadCount,
    matchCount: state.matchCount,
    selectedCount,
    view,
  });
  const scope = scopes.find(({ value }) => value === wanted)?.value ?? 'all';
  const chosen = useMemo(() => writeScope(scope, selection, view), [scope, selection, view]);
  return { scope, scopes, chosen, choose: setWanted };
}

function describeWork(estimate: RunEstimate | undefined) {
  if (estimate === undefined) {
    return 'Leads with an answer are left out unless you include them.';
  }
  return `${formatNumber(estimate.runCount)} will run. Leads with an answer are left out unless you include them.`;
}

type LeadsPartProps = {
  estimate: RunEstimate | undefined;
  include: RunGroups;
  scope: ReturnType<typeof useScope>;
  onInclude: (include: RunGroups) => void;
};

function LeadsPart({ estimate, include, scope, onInclude }: LeadsPartProps) {
  const heldCount = estimate?.heldCount ?? 0;
  return (
    <PanelSection title="Leads">
      <SelectField
        label="Leads"
        isLabelHidden
        options={scope.scopes}
        value={scope.scope}
        onChange={scope.choose}
      />
      <p className={classes['note']}>
        {describeWork(estimate)}
        {heldCount > 0 && ` ${formatNumber(heldCount)} are already in a run.`}
      </p>
      {scope.scope !== 'failed' &&
        groups.map(({ key, label }) => {
          const count = estimate?.counts[key];
          return (
            <ChoiceRow
              key={key}
              label={label}
              checked={include[key]}
              disabled={count === 0}
              {...(count === undefined ? {} : { count })}
              onChange={(isIncluded) => {
                onInclude({ ...include, [key]: isIncluded });
              }}
            />
          );
        })}
    </PanelSection>
  );
}

function CostPart({ estimate }: { estimate: RunEstimate }) {
  const { mostMicros, perLeadMicros, runCount, withoutAnswerMicros } = estimate;
  const withoutAnswer = describeWithoutAnswer(withoutAnswerMicros);
  if (perLeadMicros === 0) {
    return (
      <PanelSection title="Cost">
        <p className={classes['note']}>This column is free. It takes no credits.</p>
      </PanelSection>
    );
  }
  return (
    <PanelSection title="Cost">
      <FactList>
        <FactRow name="Most for one lead">{formatCredits(perLeadMicros, 'most')}</FactRow>
        <FactRow name={`Most for ${formatCount(runCount, 'lead')}`} isTotal>
          {formatCredits(mostMicros, 'most')}
        </FactRow>
      </FactList>
      <p className={classes['note']}>
        {withoutAnswer ?? 'Most leads take less. You only use what the run needs.'}
      </p>
    </PanelSection>
  );
}

type LimitPartProps = {
  limit: number | null;
  usage: Usage;
  isWrong: boolean;
  onChange: (limit: number | null) => void;
};

function LimitPart({ limit, usage, isWrong, onChange }: LimitPartProps) {
  const { left } = toCredits(usage);
  return (
    <PanelSection title="Spending limit">
      <AmountField
        label="Spending limit"
        isLabelHidden
        unit="credits"
        hasTenths
        max={maximumRunLimitMicros / microsPerCredit}
        value={limit}
        onChange={onChange}
        note="The run pauses before it would go over."
        {...(isWrong ? { error: `Enter ${formatCredits(minimumRunLimitMicros)} or more.` } : {})}
      />
      {left !== null && usage.allowanceMicros !== null && (
        <FactList>
          <FactRow name="Left this month">
            {`${formatNumber(left)} of ${formatCreditCount(usage.allowanceMicros)}`}
          </FactRow>
        </FactList>
      )}
    </PanelSection>
  );
}

type BlockInput = { estimate: RunEstimate | undefined; isAvailable: boolean };
type Block = { title: string; text?: string; canBuy?: boolean };

function findBlock({ estimate, isAvailable }: BlockInput): Block | null {
  if (!isAvailable) {
    return { title: 'Enrichment is not running on this server.' };
  }
  if (estimate === undefined) {
    return null;
  }
  if (estimate.runCount === 0) {
    return { title: 'Every lead here already has an answer or is in a run.' };
  }
  const isFree = estimate.perLeadMicros === 0;
  return !isFree && toCredits(estimate.usage).left === 0
    ? { title: 'No credits left this month.', canBuy: true }
    : null;
}

function isTooLow(credits: number | null) {
  return credits === null || toMicros(credits) < minimumRunLimitMicros;
}

function useStart(column: ListColumn) {
  const { listId, store, state } = useList();
  const close = useClosing();
  const scope = useScope(column);
  const [include, setInclude] = useState(usualGroups);
  const [typedLimit, setTypedLimit] = useState<number | null>();
  const [isBusy, setIsBusy] = useState(false);
  const [isChecked, setIsChecked] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const hasStarted = useRef(false);
  const asked = { selection: scope.chosen, include };
  const { estimate, isLoading, problem, reload } = useEstimate({
    listId,
    columnId: column.id,
    ...asked,
  });
  const usual = estimate === undefined ? null : estimate.defaultLimitMicros / microsPerCredit;
  const limit = typedLimit === undefined ? usual : typedLimit;
  const isFree = estimate?.perLeadMicros === 0;
  const isWrong = isChecked && !isFree && isTooLow(limit);

  useEffect(
    () => () => {
      if (hasStarted.current) {
        focusRunTitle();
      }
    },
    [],
  );

  async function start() {
    setIsChecked(true);
    if (!isFree && isTooLow(limit)) {
      return false;
    }
    setIsBusy(true);
    setRefusal(null);
    const { error, value } = await sendListCommand(listId, {
      intent: 'start-run',
      columnId: column.id,
      ...asked,
      limitMicros: isFree || limit === null ? null : toMicros(limit),
    });
    await store.refresh();
    if (value === undefined) {
      setRefusal(error);
      setIsBusy(false);
      reload();
      return true;
    }
    hasStarted.current = true;
    close();
    return true;
  }

  return {
    block: findBlock({ estimate, isAvailable: state.head.isEnrichmentAvailable }),
    close,
    estimate,
    include,
    isBusy,
    isFree,
    isLoading,
    isWrong,
    limit,
    problem: refusal ?? problem,
    scope,
    start,
    changeInclude: setInclude,
    changeLimit: (next: number | null) => {
      setTypedLimit(next);
      setIsChecked(false);
    },
  };
}

type RunButtonsProps = { run: ReturnType<typeof useStart> };

function RunButtons({ run }: RunButtonsProps) {
  const { canBuyCredits } = useWorkspaceSummary();
  const { block, estimate, isBusy, isLoading, problem } = run;
  const words =
    estimate === undefined ? 'Run leads' : `Run ${formatCount(estimate.runCount, 'lead')}`;
  return (
    <PanelSection>
      {block !== null && (
        <div className={classes['notice']} role="status">
          <Notice tone="plain" title={block.title}>
            {block.canBuy === true && canBuyCredits && (
              <TextLink to="/settings/plan/buy">Get more credits</TextLink>
            )}
          </Notice>
        </div>
      )}
      {problem !== null && !isLoading && (
        <div className={classes['notice']}>
          <Notice isAnnounced title={problem} />
        </div>
      )}
      <div className={classes['buttons']}>
        <Button
          type="submit"
          variant="primary"
          icon="play"
          isBusy={isBusy}
          disabled={estimate === undefined || isLoading || block !== null}
        >
          {isBusy ? 'Starting run' : words}
        </Button>
        <Button onClick={run.close}>Cancel</Button>
      </div>
    </PanelSection>
  );
}

function ColumnRun({ column }: { column: ListColumn }) {
  const { state } = useList();
  const formId = useId();
  const run = useStart(column);
  const { estimate, isLoading } = run;
  return (
    <SidePanel title={`Run ${column.name}`} note={state.head.name} onClose={run.close}>
      <form
        id={formId}
        aria-busy={isLoading || run.isBusy}
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          void run.start().then((isSent) => {
            if (!isSent) {
              form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
            }
          });
        }}
      >
        <LeadsPart
          estimate={estimate}
          include={run.include}
          scope={run.scope}
          onInclude={run.changeInclude}
        />
        {estimate !== undefined && <CostPart estimate={estimate} />}
        {estimate !== undefined && !run.isFree && (
          <LimitPart
            limit={run.limit}
            usage={estimate.usage}
            isWrong={run.isWrong}
            onChange={run.changeLimit}
          />
        )}
        <RunButtons run={run} />
      </form>
    </SidePanel>
  );
}

export function StartRunPanel({ columnId }: { columnId: string }) {
  const { state } = useList();
  const close = useClosing();
  const column = state.head.columns.find(({ id }) => id === columnId);
  if (column?.kind !== 'waterfall') {
    return (
      <SidePanel title="Run enrichment" note={state.head.name} onClose={close}>
        <PanelSection>
          <p className={classes['note']}>This column is not in the list anymore.</p>
          <div className={classes['buttons']}>
            <Button onClick={close}>Close</Button>
          </div>
        </PanelSection>
      </SidePanel>
    );
  }
  return <ColumnRun column={column} />;
}
