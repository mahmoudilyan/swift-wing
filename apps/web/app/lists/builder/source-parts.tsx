import { ChoiceRow, SegmentedControl } from '@swift-wing/ui';
import { formatCount } from '../../format-count.ts';
import type { RulesEditorProps } from './rules-editor.tsx';
import classes from './source-parts.module.css';

export function SourceLine({ builder }: RulesEditorProps) {
  const { builder: facts, chooseSource, source } = builder;
  const note =
    source === 'people'
      ? "People you don't have yet, 1 credit each"
      : `${formatCount(facts.peopleCount, 'lead')} in ${formatCount(facts.listCount, 'list')}, at no cost`;
  return (
    <div className={classes['source']}>
      {facts.into === null && (
        <div className={classes['switch']}>
          <SegmentedControl
            label="Where the leads come from"
            isWide
            options={[
              { value: 'people', label: 'New people' },
              { value: 'leads', label: 'Your leads' },
            ]}
            value={source}
            onChange={(value) => {
              chooseSource(value === 'leads' ? 'leads' : 'people');
            }}
          />
        </div>
      )}
      <span className={classes['sourceNote']}>{note}</span>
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
