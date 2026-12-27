import { describeFailure, describeStep } from '@swift-wing/shared';
import type {
  FailureWords,
  WorkflowFailureCode,
  WorkflowFailures,
  WorkflowStep,
} from '@swift-wing/shared';
import { Button, Notice, PanelSection, SidePanel } from '@swift-wing/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatCount, formatNumber } from '../../format-count.ts';
import { useBuilderPage } from '../builder/builder-context.ts';
import { useCanEdit } from '../builder/use-can-edit.ts';
import { nameLead } from '../describe-test.ts';
import { AccountLink } from './account-notice.tsx';
import { PanelText } from './fields.tsx';
import classes from './panel.module.css';
import { useFailures } from './use-failures.ts';

type Reason = WorkflowFailures['reasons'][number];

const refusals: readonly WorkflowFailureCode[] = [
  'missing_property',
  'invalid_value',
  'address_refused',
  'refused',
];

const fields: Partial<Record<WorkflowFailureCode, string>> = {
  channel_missing: 'channel',
  address_refused: 'url',
  address_blocked: 'url',
  no_input_column: 'inputs.company',
  list_deleted: 'sheetId',
  list_full: 'sheetId',
  audience_deleted: 'audienceId',
};

function addProperty(step: WorkflowStep, { detail }: Reason): WorkflowStep {
  const property = detail?.property;
  if (step.type !== 'send_to_hubspot' || property === undefined) {
    return step;
  }
  const isSent = step.mapping.some((sent) => sent.property === property);
  const added = { property, label: detail?.label ?? property, source: null, fixed: null };
  return isSent ? step : { ...step, mapping: [...step.mapping, added] };
}

function useChange(step: WorkflowStep) {
  const { edits, focus, open } = useBuilderPage();
  return (reason: Reason) => {
    const changed = addProperty(step, reason);
    if (changed !== step) {
      edits.changeStep(changed);
    }
    open({ kind: 'step', stepId: step.id });
    const name = fields[reason.code] ?? `mapping.${reason.detail?.property ?? 'email'}`;
    focus({ kind: 'field', name });
  };
}

type FailureActionProps = { action: FailureWords['action']; onChange: () => void };

function FailureAction({ action, onChange }: FailureActionProps) {
  const canEdit = useCanEdit();
  if (action === null) {
    return null;
  }
  if (action.kind !== 'change') {
    return (
      <div>
        <AccountLink>{action.label}</AccountLink>
      </div>
    );
  }
  return (
    canEdit && (
      <div>
        <Button onClick={onChange}>{action.label}</Button>
      </div>
    )
  );
}

function FailureReasons({ failures, step }: { failures: WorkflowFailures; step: WorkflowStep }) {
  const { open, options, startList } = useBuilderPage();
  const canEdit = useCanEdit();
  const change = useChange(step);
  const listName =
    step.type === 'change_list'
      ? options.lists.find(({ id }) => id === step.sheetId)?.name
      : startList?.name;
  const described = failures.reasons.map((reason) => ({
    reason,
    words: describeFailure({ ...reason, step, listName }),
  }));
  const canChange = described.some(({ words }) => words.action?.kind === 'change');
  return (
    <>
      {described.map(({ reason, words }) => (
        <PanelSection
          key={`${reason.code}-${reason.detail?.property ?? ''}-${reason.detail?.httpStatus ?? ''}`}
          title={words.heading}
        >
          <p className={classes['words']}>{words.text}</p>
          <FailureAction
            action={words.action}
            onChange={() => {
              change(reason);
            }}
          />
        </PanelSection>
      ))}
      {canEdit && !canChange && (
        <PanelSection>
          <div className={classes['stepButtons']}>
            <Button
              variant="quiet"
              icon="settings"
              onClick={() => {
                open({ kind: 'step', stepId: step.id });
              }}
            >
              Step settings
            </Button>
          </div>
        </PanelSection>
      )}
    </>
  );
}

function SendAgain({ count, stepId }: { count: number; stepId: string }) {
  const { actions, draft } = useBuilderPage();
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send() {
    setIsBusy(true);
    setProblem(null);
    setProblem(await actions.sendAgain(stepId));
    setIsBusy(false);
  }

  return (
    <PanelSection>
      <div>
        <Button
          icon="retry"
          isBusy={isBusy}
          disabled={draft.isChanged || count === 0}
          onClick={() => void send()}
        >
          {isBusy ? 'Sending again' : `Send ${formatCount(count, 'lead')} again`}
        </Button>
      </div>
      {draft.isChanged && <PanelText>Save your changes first.</PanelText>}
      {problem !== null && <Notice isAnnounced title={problem} />}
    </PanelSection>
  );
}

type Failures = ReturnType<typeof useFailures>;

function LeftOut({ failed, failures }: { failures: Failures; failed: number }) {
  const { isLoading, leads, showMore } = failures;
  return (
    <PanelSection title="Leads that didn't arrive">
      <ul role="list" className={classes['leads']} aria-busy={isLoading}>
        {leads.map((lead) => (
          <li key={lead.enrollmentId} className={classes['lead']}>
            <Link to={`/lists/${lead.sheetId}/leads/${lead.rowId}`}>{nameLead(lead)}</Link>
            <span>{lead.name === '' ? '' : lead.company}</span>
          </li>
        ))}
      </ul>
      {leads.length < failed && leads.length > 0 && (
        <div>
          <Button variant="quiet" isBusy={isLoading} onClick={showMore}>
            Show more
          </Button>
        </div>
      )}
    </PanelSection>
  );
}

const nobody = { failed: 0, reached: 0 };

function useCounted(stepId: string, first: WorkflowFailures | undefined) {
  const { statistics } = useBuilderPage();
  const { failed, reached } = first ?? statistics?.steps[stepId] ?? nobody;
  const isRefused = first?.reasons.every(({ code }) => refusals.includes(code)) ?? true;
  const leads = formatCount(Math.max(reached, failed), 'lead');
  const note = `${formatNumber(failed)} of ${leads} ${isRefused ? 'refused' : 'stopped'}`;
  return { failed, note };
}

export function FailuresPanel({ step, workflowId }: { step: WorkflowStep; workflowId: string }) {
  const { close, names } = useBuilderPage();
  const failures = useFailures(workflowId, step.id);
  const { first, hasFailed } = failures;
  const { failed, note } = useCounted(step.id, first);
  return (
    <SidePanel covers="phone" title={describeStep(step, names).name} note={note} onClose={close}>
      {hasFailed && (
        <Notice isAnnounced title="We could not load what went wrong.">
          Close this and try again.
        </Notice>
      )}
      {first !== undefined && <FailureReasons failures={first} step={step} />}
      <LeftOut failures={failures} failed={failed} />
      <SendAgain count={failed} stepId={step.id} />
    </SidePanel>
  );
}
