import { platformLabels, signalActionTypes, signalWatches } from '@swift-wing/shared';
import type { SignalActionType } from '@swift-wing/shared';
import { ActionRow, AmountField, Button, SelectField, TextField } from '@swift-wing/ui';
import { Link } from 'react-router';
import { FormNote, FormPart } from '../ads/form-part.tsx';
import { ConnectButton } from '../connect/connect-button.tsx';
import type { Moments } from '../describe-time.ts';
import { ChannelField } from './channel-field.tsx';
import { actionMarks, describeActionState } from './describe-actions.ts';
import type { ActionState } from './describe-actions.ts';
import { nameAction } from './describe-signals.ts';
import { listReceivers } from './signal-draft.ts';
import classes from './signal-form.module.css';
import type { SignalForm } from './use-signal-form.ts';

function ReceiverField({ form: { change, draft, errors, options } }: { form: SignalForm }) {
  const lists = listReceivers(draft.kind, options.lists);
  return (
    <div data-problem={errors.listId !== undefined || undefined}>
      <SelectField
        label={signalWatches[draft.kind] === 'account' ? 'Add the person to' : 'Add the company to'}
        look="form"
        isSearchable
        placeholder="Choose a list"
        options={lists.map(({ id, name }) => ({ value: id, label: name }))}
        value={draft.listId}
        error={errors.listId}
        note={
          lists.length === 0 ? (
            <>
              There is no list yet. <Link to="/lists/new">Make a list</Link>
            </>
          ) : undefined
        }
        onChange={(listId) => {
          change({
            listId,
            leaveOutSheetIds: draft.leaveOutSheetIds.filter((id) => id !== listId),
          });
        }}
      />
    </div>
  );
}

function AudienceField({ form: { change, draft, errors, options } }: { form: SignalForm }) {
  return (
    <SelectField
      label="Ad audience"
      isLabelHidden
      isSearchable
      placeholder="Choose an audience"
      options={options.audiences.map(({ id, name }) => ({ value: id, label: name }))}
      value={draft.audienceId}
      error={errors.add_to_audience}
      onChange={(audienceId) => {
        change({ audienceId });
      }}
    />
  );
}

function WorkflowField({ form: { change, draft, errors, options } }: { form: SignalForm }) {
  return (
    <SelectField
      label="Workflow to start"
      isLabelHidden
      isSearchable
      placeholder="Choose a workflow"
      options={options.workflows.map(({ enabled, id, name }) => ({
        value: id,
        label: enabled ? name : `${name}, off`,
      }))}
      value={draft.workflowId}
      error={errors.start_workflow}
      onChange={(workflowId) => {
        change({ workflowId });
      }}
    />
  );
}

function WebhookField({ form: { change, draft, errors } }: { form: SignalForm }) {
  return (
    <TextField
      type="url"
      label="Webhook address"
      isLabelHidden
      autoComplete="off"
      placeholder="https://"
      value={draft.url}
      error={errors.call_webhook}
      onChange={({ currentTarget: { value } }) => {
        change({ url: value });
      }}
    />
  );
}

function renderTarget(type: SignalActionType, form: SignalForm) {
  switch (type) {
    case 'post_to_slack':
      return <ChannelField form={form} />;
    case 'add_to_audience':
      return <AudienceField form={form} />;
    case 'start_workflow':
      return <WorkflowField form={form} />;
    case 'call_webhook':
      return <WebhookField form={form} />;
    default:
      return undefined;
  }
}

function renderWayOut({ connect, link }: ActionState, returnTo: string) {
  if (connect !== undefined) {
    return (
      <ConnectButton
        platform={connect.platform}
        returnTo={returnTo}
        label={`${connect.words}${connect.words === 'Connect' ? '' : ' to'} ${platformLabels[connect.platform]}`}
      >
        {connect.words}
      </ConnectButton>
    );
  }
  return (
    link !== undefined && (
      <Button component={Link} to={link.to}>
        {link.words}
      </Button>
    )
  );
}

type ThenPartProps = { form: SignalForm; moments: Moments; returnTo: string };

function ActionField({
  form,
  moments,
  returnTo,
  type,
}: ThenPartProps & { type: SignalActionType }) {
  const { change, draft, errors, options } = form;
  const state = describeActionState(type, options, moments);
  const isChosen = draft.chosen.includes(type);
  return (
    <div data-problem={errors[type] !== undefined || undefined}>
      <ActionRow
        {...actionMarks[type]}
        name={nameAction(type)}
        note={state.note}
        isFailed={state.isFailed}
        checked={isChosen}
        disabled={!state.isUsable && !isChosen}
        target={state.isUsable ? renderTarget(type, form) : undefined}
        action={state.isUsable ? undefined : renderWayOut(state, returnTo)}
        onChange={(isTicked) => {
          change({
            chosen: isTicked
              ? [...draft.chosen, type]
              : draft.chosen.filter((other) => other !== type),
          });
        }}
      />
    </div>
  );
}

const restAlone = 'Somebody without a company counts alone. ';
const restApart = 'A cancellation counts apart from a booking. ';

function describeRest({ kind, meetingChange, restDays }: SignalForm['draft']) {
  if (restDays === null) {
    return '';
  }
  if (restDays === 0) {
    return 'Every time it happens. ';
  }
  const isMeeting = kind === 'meeting';
  const alone = isMeeting ? restAlone : '';
  const apart = isMeeting && meetingChange === 'any' ? restApart : '';
  return `Once for each company in ${restDays === 1 ? '1 day' : `${String(restDays)} days`}. ${alone}${apart}`;
}

export function ThenPart(props: ThenPartProps) {
  const { form } = props;
  const { change, draft, errors } = form;
  return (
    <FormPart title="Then">
      {signalWatches[draft.kind] !== 'list' && <ReceiverField form={form} />}
      <div>
        {signalActionTypes.map((type) => (
          <ActionField key={type} {...props} type={type} />
        ))}
      </div>
      <div
        className={classes['number']}
        data-problem={errors.mostPerDay !== undefined || undefined}
      >
        <span className={classes['numberName']}>Act on at most</span>
        <AmountField
          label="Act on at most, each day"
          isLabelHidden
          unit="a day"
          value={draft.mostPerDay}
          error={errors.mostPerDay}
          onChange={(mostPerDay) => {
            change({ mostPerDay });
          }}
        />
      </div>
      <FormNote>{describeRest(draft)}A workflow can wait, choose and do more than these.</FormNote>
    </FormPart>
  );
}

type EditedAsWorkflowProps = { workflow: { id: string; name: string } | null };

export function EditedAsWorkflow({ workflow }: EditedAsWorkflowProps) {
  return (
    <FormPart title="Then">
      {workflow === null ? (
        <FormNote>Its workflow was deleted. Swiftwing adds the company to your list only.</FormNote>
      ) : (
        <FormNote>
          Edited as a workflow. What happens next is decided in{' '}
          <Link to={`/workflows/${workflow.id}`}>
            <bdi>{workflow.name}</bdi>
          </Link>
          .
        </FormNote>
      )}
    </FormPart>
  );
}
