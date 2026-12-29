import { longestJobWords, maximumJobWords } from '@swift-wing/shared';
import { SelectField, TextListField } from '@swift-wing/ui';
import { FormNote } from '../ads/form-part.tsx';
import { RuleField } from './rule-field.tsx';
import type { SignalDraft } from './signal-draft.ts';
import type { SignalForm } from './use-signal-form.ts';

const placeOptions: readonly { value: SignalDraft['lookIn']; label: string }[] = [
  { value: 'title', label: 'In the job title' },
  { value: 'post', label: 'In the job title or the text' },
];

export function JobFields({ form: { change, draft, errors } }: { form: SignalForm }) {
  const { lookIn, words } = draft;
  return (
    <>
      <RuleField joiner="and" name="Job post says" hasProblem={errors.words !== undefined}>
        <TextListField
          label="Job titles or words"
          isLabelHidden
          placeholder="Such as Head of Sales"
          maxTexts={maximumJobWords}
          texts={words}
          error={errors.words}
          note={`Press Enter after each. Any one of them is enough, and only whole words count. Up to ${String(maximumJobWords)}, each up to ${String(longestJobWords)} letters.`}
          onChange={(texts) => {
            change({ words: texts });
          }}
        />
      </RuleField>
      <RuleField joiner="and" name="Words are">
        <SelectField
          label="Where to look for the words"
          isLabelHidden
          look="form"
          options={placeOptions}
          value={lookIn}
          onChange={(value) => {
            change({
              lookIn: placeOptions.find((option) => option.value === value)?.value ?? 'title',
            });
          }}
        />
        <FormNote>
          Swiftwing looks for new job posts once a day. When the job source does not know a company,
          Swiftwing reads its own careers page once a week, and there only the title counts. Once a
          limit below is reached, the other job posts of that day are not read.
        </FormNote>
      </RuleField>
    </>
  );
}
