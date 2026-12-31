import {
  formatCreditCount,
  formatCredits,
  maximumRunLimitMicros,
  microsPerCredit,
  roundCreditsUp,
  toCredits,
  toMicros,
} from '@swift-wing/shared';
import type { RunSummary, Usage } from '@swift-wing/shared';
import { AmountField, Button, Dialog, FactList, FactRow } from '@swift-wing/ui';
import { useEffect, useId, useState } from 'react';
import type { SubmitEvent } from 'react';
import { formatNumber } from '../format-count.ts';
import { sendListCommand } from '../leads/store/list-api.ts';
import { DialogError } from '../settings/dialog-error.tsx';
import classes from '../settings/dialog-parts.module.css';
import { sendRunCommand } from './send-run-command.ts';

type RaiseLimitDialogProps = {
  listId: string;
  runs: readonly RunSummary[];
  usage: Usage;
  onChanged: () => Promise<void>;
  onClose: () => void;
};

const fallbackCredits = 50;
const nobody = { failed: false, notFound: false, found: false, typed: false };

async function loadUsualLimit(listId: string, { columnId }: RunSummary, signal: AbortSignal) {
  if (columnId === null) {
    return undefined;
  }
  const { value } = await sendListCommand(
    listId,
    { intent: 'estimate', columnId, include: nobody, selection: { kind: 'rows', rowIds: [] } },
    signal,
  );
  return value?.defaultLimitMicros;
}

const readLeast = ({ limitMicros, spentMicros }: RunSummary) =>
  Math.max(limitMicros ?? 0, spentMicros);

function checkLimit(run: RunSummary, credits: number | null) {
  const least = readLeast(run);
  if (credits !== null && toMicros(credits) > least) {
    return undefined;
  }
  return `Enter more than ${formatCredits(least, 'most')}.`;
}

function useLimits(listId: string, runs: readonly RunSummary[]) {
  const [limits, setLimits] = useState<Readonly<Record<string, number | null>>>({});
  const [first] = useState(runs[0]);
  const [usual, setUsual] = useState<number | null>(null);

  useEffect(() => {
    if (first === undefined) {
      return;
    }
    const controller = new AbortController();
    void loadUsualLimit(listId, first, controller.signal).then((micros) => {
      if (!controller.signal.aborted) {
        setUsual(micros === undefined ? fallbackCredits : micros / microsPerCredit);
      }
    });
    return () => {
      controller.abort();
    };
  }, [first, listId]);

  return {
    isReady: usual !== null,
    read: (run: RunSummary) => {
      const typed = limits[run.id];
      if (typed !== undefined || usual === null) {
        return typed ?? null;
      }
      return Math.min(
        roundCreditsUp(readLeast(run) + toMicros(usual)),
        maximumRunLimitMicros / microsPerCredit,
      );
    },
    change: (run: RunSummary, credits: number | null) => {
      setLimits((current) => ({ ...current, [run.id]: credits }));
    },
  };
}

function UsageFacts({ runs, usage }: Pick<RaiseLimitDialogProps, 'runs' | 'usage'>) {
  const { left } = toCredits(usage);
  const spentMicros = runs.reduce((total, run) => total + run.spentMicros, 0);
  return (
    <div className={classes['facts']}>
      <FactList>
        <FactRow name="Credits used">{formatCredits(spentMicros)}</FactRow>
        {left !== null && usage.allowanceMicros !== null && (
          <FactRow name="Left this month">
            {`${formatNumber(left)} of ${formatCreditCount(usage.allowanceMicros)}`}
          </FactRow>
        )}
      </FactList>
    </div>
  );
}

export function RaiseLimitDialog({
  listId,
  runs,
  usage,
  onChanged,
  onClose,
}: RaiseLimitDialogProps) {
  const formId = useId();
  const limits = useLimits(listId, runs);
  const [isBusy, setIsBusy] = useState(false);
  const [isChecked, setIsChecked] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function raise() {
    const wrong = runs.find((run) => checkLimit(run, limits.read(run)) !== undefined);
    setIsChecked(true);
    if (wrong !== undefined) {
      document.getElementById(formId)?.querySelector('input')?.focus();
      return;
    }
    setIsBusy(true);
    const answers = await Promise.all(
      runs.map((run) =>
        sendRunCommand(run.id, {
          intent: 'raise-limit',
          limitMicros: toMicros(limits.read(run) ?? 0),
        }),
      ),
    );
    await onChanged();
    const refused = answers.find(({ error }) => error !== undefined);
    if (refused === undefined) {
      onClose();
      return;
    }
    setProblem(refused.error);
    setIsBusy(false);
  }

  return (
    <Dialog
      isOpen
      width={480}
      title="Raise the limit"
      isBusy={isBusy}
      onClose={onClose}
      actions={
        <>
          <Button disabled={isBusy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            isBusy={isBusy}
            disabled={!limits.isReady}
          >
            {isBusy ? 'Raising' : 'Raise and resume'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className={classes['form']}
        aria-busy={!limits.isReady || isBusy}
        onSubmit={(event: SubmitEvent) => {
          event.preventDefault();
          void raise();
        }}
      >
        {runs.map((run) => {
          const value = limits.read(run);
          const error = isChecked ? checkLimit(run, value) : undefined;
          return (
            <AmountField
              key={run.id}
              label={runs.length === 1 ? 'Spending limit' : run.columnName}
              unit="credits"
              hasTenths
              max={maximumRunLimitMicros / microsPerCredit}
              value={value}
              onChange={(credits) => {
                limits.change(run, credits);
              }}
              {...(error === undefined ? {} : { error })}
            />
          );
        })}
      </form>
      <UsageFacts runs={runs} usage={usage} />
      <DialogError error={problem} />
    </Dialog>
  );
}
