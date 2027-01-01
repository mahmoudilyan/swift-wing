import { companyPriceMicros, formatCredits, personPriceMicros } from '@swift-wing/shared';
import type { ListBuilder } from '@swift-wing/shared';
import { ChoiceRow, SegmentedControl } from '@swift-wing/ui';
import { formatCount } from '../../format-count.ts';
import type { LeadSource } from '../read-source.ts';
import type { RulesEditorProps } from './rules-editor.tsx';
import classes from './source-parts.module.css';

type SourceLineProps = {
  facts: ListBuilder;
  onChoose: (source: LeadSource) => void;
  source: LeadSource;
};

const sourceOptions: { value: LeadSource; label: string }[] = [
  { value: 'people', label: 'New people' },
  { value: 'companies', label: 'Companies' },
  { value: 'leads', label: 'Your leads' },
];

function describeSource(source: LeadSource, { listCount, peopleCount }: ListBuilder) {
  switch (source) {
    case 'people':
      return `People you don't have yet, from ${formatCredits(personPriceMicros)} each`;
    case 'companies':
      return `Companies by what their website uses, from ${formatCredits(companyPriceMicros)} each`;
    case 'leads':
      return `${formatCount(peopleCount, 'lead')} in ${formatCount(listCount, 'list')}, at no cost`;
  }
}

export function SourceLine({ facts, onChoose, source }: SourceLineProps) {
  return (
    <div className={classes['source']}>
      {facts.into === null && (
        <div className={classes['switch']}>
          <SegmentedControl
            label="Where the leads come from"
            options={sourceOptions}
            value={source}
            onChange={(value) => {
              onChoose(sourceOptions.find((option) => option.value === value)?.value ?? 'people');
            }}
          />
        </div>
      )}
      <span className={classes['sourceNote']}>{describeSource(source, facts)}</span>
    </div>
  );
}

export function ChoicePart({ builder: { builder, change, source, state } }: RulesEditorProps) {
  if (source === 'leads') {
    return (
      <fieldset className={classes['choices']}>
        <legend className={classes['choicesTitle']}>Keep in step</legend>
        <ChoiceRow
          label="Add new leads that match, and take out the ones that stop matching"
          checked={state.isLive}
          onChange={(isLive) => {
            change({ kind: 'edit', part: { isLive } });
          }}
        />
      </fieldset>
    );
  }
  return (
    <fieldset className={classes['choices']}>
      <legend className={classes['choicesTitle']}>Leave out</legend>
      <ChoiceRow
        label="People already in your lists"
        count={builder.peopleCount}
        checked={state.leaveOutKnown}
        onChange={(leaveOutKnown) => {
          change({ kind: 'edit', part: { leaveOutKnown } });
        }}
      />
      <ChoiceRow
        label="People who asked not to be contacted"
        count={builder.doNotContactCount}
        checked={state.leaveOutDoNotContact}
        onChange={(leaveOutDoNotContact) => {
          change({ kind: 'edit', part: { leaveOutDoNotContact } });
        }}
      />
    </fieldset>
  );
}
