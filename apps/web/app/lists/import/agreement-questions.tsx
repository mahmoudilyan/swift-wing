import { longestAgreementAnswer } from '@swift-wing/shared';
import { OptionList, Text, TextField } from '@swift-wing/ui';
import { useId } from 'react';
import type { ReactNode } from 'react';
import {
  chooseHow,
  chooseOrder,
  choosePurpose,
  describeEmailsOnly,
  describeOrder,
} from './agreement-choices.ts';
import type { AgreementView, ImportSource } from './agreement-choices.ts';
import classes from './agreement-questions.module.css';
import type { ImportChoices } from './choose-columns.ts';

type QuestionProps<Answer extends string> = {
  label: string;
  options: readonly { value: Answer; name: string }[];
  value: Answer | null;
  error: string | undefined;
  onChange: (value: Answer) => void;
  children?: ReactNode;
};

const purposes = [
  { value: 'ads', name: 'Ads on social networks' },
  { value: 'emails', name: 'Only emails' },
] as const;
const wayExample = 'For example: Tick box in our plugin, with a link to it';
const wayForEmptyRows = `${wayExample}. We use it for rows without an answer. Without one, a row gets no date.`;

function Question<Answer extends string>({
  label,
  options,
  value,
  error,
  onChange,
  children,
}: QuestionProps<Answer>) {
  const id = useId();
  return (
    <div className={classes['question']}>
      <Text look="control-label" id={id}>
        {label}
      </Text>
      <OptionList
        label={label}
        labelledBy={id}
        options={options}
        value={value}
        error={error}
        onChange={(next) => {
          const chosen = options.find((option) => option.value === next);
          if (chosen !== undefined) {
            onChange(chosen.value);
          }
        }}
      />
      {children}
    </div>
  );
}

type AgreementQuestionsProps = {
  source: ImportSource;
  choices: ImportChoices;
  view: AgreementView;
  leftOutNames: readonly string[];
  isProblemShown: boolean;
  onChange: (choices: ImportChoices) => void;
};

export function AgreementQuestions({
  source,
  choices,
  view,
  leftOutNames,
  isProblemShown,
  onChange,
}: AgreementQuestionsProps) {
  const problems = isProblemShown ? view.problems : {};
  const order = view.unclearDate === null ? null : describeOrder(view.unclearDate);
  return (
    <>
      {view.asksPurpose && (
        <Question
          label="What did these people agree to?"
          options={purposes}
          value={choices.purpose}
          error={problems.purpose}
          onChange={(purpose) => {
            onChange(choosePurpose(source, choices, purpose));
          }}
        >
          <div role="status" className={classes['note']}>
            {leftOutNames.length > 0 && describeEmailsOnly(leftOutNames)}
          </div>
        </Question>
      )}
      {order !== null && (
        <Question
          label={order.label}
          options={order.options}
          value={choices.order}
          error={problems.order}
          onChange={(chosen) => {
            onChange(chooseOrder(choices, chosen));
          }}
        />
      )}
      {view.asksHow && (
        <TextField
          label="How did they agree?"
          note={view.hasAnswers ? wayForEmptyRows : wayExample}
          maxLength={longestAgreementAnswer}
          autoComplete="off"
          error={problems.how}
          value={choices.how}
          onChange={(event) => {
            onChange(chooseHow(choices, event.currentTarget.value));
          }}
        />
      )}
    </>
  );
}
