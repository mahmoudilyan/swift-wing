import { platformLabels } from '@swift-wing/shared';
import type { WorkflowStep } from '@swift-wing/shared';
import { Button, Checkbox, PanelSection, Text, TextField } from '@swift-wing/ui';
import { useState } from 'react';
import { TextLink } from '../../components/text-action.tsx';
import { useBuilderPage } from '../builder/builder-context.ts';
import { ChoiceField, Field, Fields, ListField, PanelText } from './fields.tsx';
import classes from './panel.module.css';

type StepOf<Type extends WorkflowStep['type']> = Extract<WorkflowStep, { type: Type }>;

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

function LeaveWithList({ step }: { step: StepOf<'add_to_audience'> }) {
  const { definition, edits, startList } = useBuilderPage();
  const starts: readonly (string | undefined)[] = ['lead_joins_list', 'schedule'];
  return (
    starts.includes(definition.start?.type) && (
      <Checkbox
        label={`Take people out when they leave ${startList?.name ?? 'the list'}`}
        checked={step.removeWhenLeft}
        onChange={(removeWhenLeft) => {
          edits.changeStep({ ...step, removeWhenLeft });
        }}
      />
    )
  );
}

export function AudienceSettings({ step }: { step: StepOf<'add_to_audience'> }) {
  const { edits, options, problems } = useBuilderPage();
  const nameAll = ({ platforms }: (typeof options.audiences)[number]) =>
    platforms.map(({ platform }) => platformLabels[platform]);
  const chosen = options.audiences.find(({ id }) => id === step.audienceId);
  const platforms = chosen === undefined ? [] : nameAll(chosen);
  return (
    <PanelSection>
      <Fields>
        {options.audiences.length === 0 ? (
          <div data-field="audienceId">
            <PanelText>You have no ad audiences yet.</PanelText>
            <TextLink to="/ads/new" target="_blank">
              New audience
            </TextLink>
          </div>
        ) : (
          <Field name="audienceId">
            <ChoiceField
              label="Audience"
              isSearchable
              placeholder="Choose an audience"
              options={options.audiences.map((audience) => ({
                value: audience.id,
                label: [audience.name, ...nameAll(audience)].join(', '),
              }))}
              value={chosen?.id ?? null}
              error={problems.errorOf(step.id, 'audienceId')}
              onChange={(audienceId) => {
                edits.changeStep({ ...step, audienceId });
              }}
            />
          </Field>
        )}
        <LeaveWithList step={step} />
        {platforms.length > 0 && (
          <PanelText>
            {`The audience is sent to ${listFormat.format(platforms)} at its next sync.`}
          </PanelText>
        )}
      </Fields>
    </PanelSection>
  );
}

const exampleBody = JSON.stringify(
  {
    id: 'a5f2...',
    workflow: { id: '7c1e...', name: 'Enrich and route new leads' },
    list: { id: '2b90...', name: 'Clinic owners' },
    lead: {
      id: 'e41d...',
      fields: { name: 'Helen Strand', work_email: 'helen@example.com' },
      columns: { Notes: 'Met at the spring fair' },
      email_verified: true,
    },
  },
  null,
  2,
);

function SigningSecret({ secret }: { secret: string }) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <div className={classes['fields']}>
      <Text look="control-label">Signing secret</Text>
      <div className={classes['row']}>
        <span className={classes['secret']}>{`${secret.slice(0, 6)}${'•'.repeat(12)}`}</span>
        <div data-narrow="">
          <Button
            onClick={() => {
              void navigator.clipboard.writeText(secret).then(() => {
                setIsCopied(true);
              });
            }}
          >
            {isCopied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      </div>
      <PanelText>It is the same for every webhook of this workspace.</PanelText>
    </div>
  );
}

export function WebhookSettings({ step }: { step: StepOf<'call_webhook'> }) {
  const { edits, options, problems } = useBuilderPage();
  const { signingSecret } = options.webhooks;
  return (
    <>
      <PanelSection>
        <Fields>
          <Field name="url">
            <TextField
              type="url"
              label="Address"
              placeholder="https://"
              autoComplete="off"
              value={step.url}
              error={problems.errorOf(step.id, 'url')}
              onChange={({ currentTarget: { value } }) => {
                edits.changeStep({ ...step, url: value });
              }}
            />
          </Field>
          <PanelText>
            Answer within 10 seconds with a 2xx status. We try again for up to 24 hours.
          </PanelText>
          {signingSecret !== null && <SigningSecret secret={signingSecret} />}
        </Fields>
      </PanelSection>
      <PanelSection>
        <details>
          <summary className={classes['disclosure']}>What is sent</summary>
          <pre tabIndex={0} aria-label="Example" role="region" className={classes['example']}>
            {exampleBody}
          </pre>
        </details>
      </PanelSection>
    </>
  );
}

export function ListSettings({ step }: { step: StepOf<'change_list'> }) {
  const { edits, options, problems, startList } = useBuilderPage();
  const isAdding = step.action === 'add';
  const open = options.lists.filter(({ live }) => !live);
  const others = open.filter(({ id }) => id !== startList?.id);
  const lists =
    isAdding || startList === undefined || startList.live ? others : [startList, ...others];
  return (
    <PanelSection>
      <Fields>
        <ChoiceField
          label="Do this"
          options={[
            { value: 'add', label: 'Add to a list' },
            { value: 'take_out', label: 'Take out of a list' },
          ]}
          value={step.action}
          onChange={(value) => {
            const action = value === 'take_out' ? value : 'add';
            const isGone = action === 'add' && step.sheetId === startList?.id;
            edits.changeStep({ ...step, action, sheetId: isGone ? null : step.sheetId });
          }}
        />
        <ListField
          lists={lists}
          sheetId={step.sheetId}
          error={problems.errorOf(step.id, 'sheetId')}
          onChange={(sheetId) => {
            edits.changeStep({ ...step, sheetId });
          }}
        />
        {open.length < options.lists.length && (
          <PanelText>Live lists fill themselves, so leads can&apos;t be added to them.</PanelText>
        )}
      </Fields>
    </PanelSection>
  );
}
