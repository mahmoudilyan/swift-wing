import { propertyOptionsSchema, workflowFields } from '@swift-wing/shared';
import type { WorkflowStep } from '@swift-wing/shared';
import { Button, FactList, FactRow, IconButton, PanelSection, TextField } from '@swift-wing/ui';
import { useBuilderPage } from '../builder/builder-context.ts';
import { listReferences, readReference, writeReference } from '../builder/references.ts';
import { ChoiceField, Field, Fields, PanelText } from './fields.tsx';
import classes from './panel.module.css';
import { useRemote } from './use-remote.ts';

type HubspotStep = Extract<WorkflowStep, { type: 'send_to_hubspot' }>;
type Sent = HubspotStep['mapping'][number];
type Property = { name: string; label: string };

const fixedValue = 'fixed';
const mostSent = 50;

type SentRowProps = {
  sent: Sent;
  error: string | undefined;
  properties: readonly Property[];
  isConnected: boolean;
  onChange: (sent: Sent) => void;
  onRemove: () => void;
};

function PropertyField({ isConnected, onChange, properties, sent }: SentRowProps) {
  const known = properties.some(({ name }) => name === sent.property)
    ? properties
    : [{ name: sent.property, label: sent.label }, ...properties];
  return (
    <ChoiceField
      label="HubSpot property"
      isSearchable
      disabled={!isConnected}
      options={known.map(({ label, name }) => ({ value: name, label }))}
      value={sent.property}
      onChange={(property) => {
        const label = known.find(({ name }) => name === property)?.label ?? property;
        onChange({ ...sent, property, label });
      }}
    />
  );
}

function SentRow(props: SentRowProps) {
  const { error, onChange, onRemove, sent } = props;
  const { startList } = useBuilderPage();
  const isEmail = sent.property === 'email';
  const { fixed, label, source } = sent;
  return (
    <fieldset className={classes['group']} data-field={`mapping.${sent.property}`}>
      <div className={classes['groupTitle']}>
        <span>{label}</span>
        {!isEmail && <IconButton icon="cross" label={`Remove ${label}`} onClick={onRemove} />}
      </div>
      {!isEmail && <PropertyField {...props} />}
      <ChoiceField
        label="Take it from"
        isSearchable
        options={[
          ...listReferences({ fields: workflowFields, list: startList, chosen: source }),
          { value: fixedValue, label: 'A fixed value' },
        ]}
        value={source === null ? fixedValue : writeReference(source)}
        error={source === null ? undefined : error}
        onChange={(value) => {
          onChange({ ...sent, source: value === fixedValue ? null : readReference(value) });
        }}
      />
      <TextField
        label={source === null ? 'Value' : "When it's empty, send"}
        autoComplete="off"
        maxLength={1000}
        value={fixed ?? ''}
        error={source === null ? error : undefined}
        onChange={({ currentTarget: { value } }) => {
          onChange({ ...sent, fixed: value === '' ? null : value });
        }}
      />
    </fieldset>
  );
}

export function HubspotSettings({ step }: { step: HubspotStep }) {
  const { edits, options, problems } = useBuilderPage();
  const { name, state } = options.accounts.hubspot;
  const isConnected = state === 'connected';
  const { value: properties = [] } = useRemote(
    isConnected ? '/workflows/options/hubspot-properties' : null,
    propertyOptionsSchema,
  );
  const { mapping } = step;
  const change = (next: Sent[]) => {
    edits.changeStep({ ...step, mapping: next });
  };
  const unused = properties.find(
    (property) => !mapping.some((sent) => sent.property === property.name),
  );
  return (
    <>
      {isConnected && name !== null && (
        <PanelSection>
          <FactList>
            <FactRow name="Account">{name}</FactRow>
          </FactList>
        </PanelSection>
      )}
      <PanelSection title="What is sent">
        <Fields>
          <PanelText>
            Contacts are matched by email. Empty values never overwrite what HubSpot has.
          </PanelText>
          {mapping.map((sent, index) => (
            <SentRow
              key={`${index}-${sent.property === 'email' ? 'email' : 'row'}`}
              sent={sent}
              properties={properties}
              isConnected={isConnected}
              error={problems.errorOf(step.id, `mapping.${sent.property}`)}
              onChange={(changed) => {
                change(mapping.map((item, place) => (place === index ? changed : item)));
              }}
              onRemove={() => {
                change(mapping.filter((_, place) => place !== index));
              }}
            />
          ))}
          <Field name="mapping">
            <Button
              icon="plus"
              disabled={unused === undefined || mapping.length >= mostSent}
              onClick={() => {
                if (unused !== undefined) {
                  const { label, name: property } = unused;
                  change([...mapping, { property, label, source: null, fixed: null }]);
                }
              }}
            >
              Add property
            </Button>
          </Field>
        </Fields>
      </PanelSection>
    </>
  );
}
