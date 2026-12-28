import { workflowFieldLabels, lookupOutputFields } from '@swift-wing/shared';
import type { WorkflowStep } from '@swift-wing/shared';
import { Checkbox, PanelSection } from '@swift-wing/ui';
import { useBuilderPage } from '../builder/builder-context.ts';
import { ruleFields } from '../builder/references.ts';
import { Field, Fields, PanelText, ReferenceField } from './fields.tsx';

type FindStep = Extract<WorkflowStep, { type: 'find' }>;

function LookupInputs({ step }: { step: FindStep }) {
  const { edits, problems, startList } = useBuilderPage();
  const column = startList?.columns.find(({ output }) => output === step.output);
  if (startList !== undefined && column !== undefined) {
    return <PanelText>{`Uses the ${column.name} column of ${startList.name}.`}</PanelText>;
  }
  const needed = step.output === 'company_domain' ? [] : (['name'] as const);
  const label = workflowFieldLabels[lookupOutputFields[step.output]];
  return (
    <>
      {[...needed, 'company' as const].map((input) => (
        <Field key={input} name={`inputs.${input}`}>
          <ReferenceField
            label={`Take the ${input} from`}
            fields={ruleFields}
            reference={step.inputs[input]}
            error={problems.errorOf(step.id, `inputs.${input}`)}
            onChange={(reference) => {
              edits.changeStep({ ...step, inputs: { ...step.inputs, [input]: reference } });
            }}
          />
        </Field>
      ))}
      <PanelText>{`Adds a ${label} column to the list if it has none.`}</PanelText>
    </>
  );
}

export function FindSettings({ step }: { step: FindStep }) {
  const { edits } = useBuilderPage();
  return (
    <>
      <PanelSection title="Look up with">
        <Fields>
          <LookupInputs step={step} />
        </Fields>
      </PanelSection>
      <PanelSection>
        <Checkbox
          label="Skip leads that already have one"
          checked={step.skipWhenFilled}
          onChange={(skipWhenFilled) => {
            edits.changeStep({ ...step, skipWhenFilled });
          }}
        />
        <PanelText>Nothing found is fine. The lead goes on to the next step.</PanelText>
      </PanelSection>
    </>
  );
}
