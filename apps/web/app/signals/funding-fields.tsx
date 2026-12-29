import { largestRound } from '@swift-wing/shared';
import { AmountField, SelectField } from '@swift-wing/ui';
import { FormNote } from '../ads/form-part.tsx';
import { RuleField } from './rule-field.tsx';
import type { SignalDraft } from './signal-draft.ts';
import type { SignalForm } from './use-signal-form.ts';

const sizeOptions: readonly { value: SignalDraft['roundSize']; label: string }[] = [
  { value: 'any', label: 'Any round' },
  { value: 'from', label: 'From an amount up' },
];

export function FundingFields({ form: { change, draft, errors } }: { form: SignalForm }) {
  const { amountFrom, roundSize } = draft;
  return (
    <RuleField joiner="and" name="Round is" hasProblem={errors.amountFrom !== undefined}>
      <SelectField
        label="Which rounds"
        isLabelHidden
        look="form"
        options={sizeOptions}
        value={roundSize}
        onChange={(value) => {
          change({
            roundSize: sizeOptions.find((option) => option.value === value)?.value ?? 'any',
          });
        }}
      />
      {roundSize === 'from' && (
        <AmountField
          label="Amount from"
          isLabelHidden
          unit="US dollars"
          max={largestRound}
          value={amountFrom}
          error={errors.amountFrom}
          note="A round whose amount is not known does not count."
          onChange={(value) => {
            change({ amountFrom: value });
          }}
        />
      )}
      <FormNote>
        Swiftwing searches the news about each company once a week. A round counts when a second
        source confirms it, which can take a few days more.
      </FormNote>
    </RuleField>
  );
}
