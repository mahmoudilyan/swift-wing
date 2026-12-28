import { describeStep } from '@swift-wing/shared';
import type { WorkflowStep } from '@swift-wing/shared';
import { Button, FactList, FactRow, Notice, PanelSection, SidePanel } from '@swift-wing/ui';
import { formatCount, formatNumber } from '../../format-count.ts';
import { useBuilderPage } from '../builder/builder-context.ts';
import { AccountNotice } from './account-notice.tsx';
import { FindSettings } from './find-settings.tsx';
import { HubspotSettings } from './hubspot-settings.tsx';
import classes from './panel.module.css';
import { RuleSettings } from './rule-settings.tsx';
import { AudienceSettings, ListSettings, WebhookSettings } from './sending-settings.tsx';
import { SlackSettings } from './slack-settings.tsx';
import { WaitSettings } from './wait-settings.tsx';

const notes: Partial<Record<WorkflowStep['type'], string>> = {
  if_else: 'Sends each lead one of two ways',
  wait: 'Holds each lead here',
  add_to_audience: 'LinkedIn, Meta or Google Ads',
  send_to_hubspot: 'Create or update a contact',
  post_to_slack: 'One message, or one a lead',
  call_webhook: 'Sends the lead as JSON',
};

function StepSettings({ step }: { step: WorkflowStep }) {
  switch (step.type) {
    case 'if_else':
      return <RuleSettings step={step} />;
    case 'find':
      return <FindSettings step={step} />;
    case 'wait':
      return <WaitSettings step={step} />;
    case 'add_to_audience':
      return <AudienceSettings step={step} />;
    case 'send_to_hubspot':
      return <HubspotSettings step={step} />;
    case 'post_to_slack':
      return <SlackSettings step={step} />;
    case 'call_webhook':
      return <WebhookSettings step={step} />;
    case 'change_list':
      return <ListSettings step={step} />;
  }
}

function StepMonth({ step }: { step: WorkflowStep }) {
  const { statistics } = useBuilderPage();
  if (statistics === null) {
    return null;
  }
  const { failed = 0, no = 0, reached = 0, yes = 0 } = statistics.steps[step.id] ?? {};
  return (
    <PanelSection title="This month">
      <FactList>
        {step.type === 'if_else' ? (
          <>
            <FactRow name="Yes">{formatCount(yes, 'lead')}</FactRow>
            <FactRow name="No">{formatCount(no, 'lead')}</FactRow>
          </>
        ) : (
          <FactRow name="Leads">{formatNumber(reached)}</FactRow>
        )}
        {failed > 0 && <FactRow name="Failed">{formatNumber(failed)}</FactRow>}
      </FactList>
    </PanelSection>
  );
}

const fieldless: readonly string[] = ['place', 'steps'];

function PlaceProblem({ stepId }: { stepId: string }) {
  const { problems } = useBuilderPage();
  const found = problems.problems.find(
    (problem) => problem.stepId === stepId && fieldless.includes(problem.field),
  );
  return found !== undefined && <Notice title={found.message} />;
}

export function StepPanel({ step }: { step: WorkflowStep }) {
  const { close, edits, names, open, options } = useBuilderPage();
  const { name, note } = describeStep(step, names);
  const workspace = step.type === 'post_to_slack' ? options.accounts.slack.name : null;
  return (
    <SidePanel
      covers="phone"
      title={name}
      note={step.type === 'find' ? note : (workspace ?? notes[step.type])}
      onClose={close}
    >
      <PlaceProblem stepId={step.id} />
      <AccountNotice step={step} />
      <StepSettings step={step} />
      <StepMonth step={step} />
      <PanelSection>
        <div className={classes['stepButtons']}>
          <Button
            variant="quiet"
            icon="grip"
            onClick={() => {
              open({ kind: 'move', stepId: step.id });
            }}
          >
            Move step
          </Button>
          <Button
            variant="quiet"
            icon="trash"
            onClick={() => {
              edits.remove(step.id);
            }}
          >
            Remove step
          </Button>
        </div>
      </PanelSection>
    </SidePanel>
  );
}

export function MovePanel({ step }: { step: WorkflowStep }) {
  const { close, names } = useBuilderPage();
  const { name } = describeStep(step, names);
  return (
    <SidePanel covers="nothing" title={`Move ${name}`} onClose={close}>
      <PanelSection>
        <p className={classes['words']}>Press a place on the canvas.</p>
        <div>
          <Button onClick={close}>Cancel</Button>
        </div>
      </PanelSection>
    </SidePanel>
  );
}
