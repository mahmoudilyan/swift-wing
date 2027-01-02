import { longestAgreementAnswer } from '@swift-wing/shared';
import type { AgreementProblems } from '@swift-wing/shared';
import { OptionList, Text, TextField } from '@swift-wing/ui';
import { useId } from 'react';
import type { ReactNode } from 'react';
import {
  chooseDate,
  chooseHow,
  chooseOrder,
  choosePurpose,
  describeOrder,
  describePurpose,
  describeRefusals,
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
const noColumn = 'none';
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

type DateQuestionProps = Pick<
  AgreementQuestionsProps,
  'choices' | 'nameAt' | 'onChange' | 'source' | 'view'
> & { error: string | undefined };

function DateQuestion({ choices, error, nameAt, onChange, source, view }: DateQuestionProps) {
  const chosen = view.dateAt === null ? null : String(view.dateAt);
  return (
    <Question
      label="Which column says when they agreed to ads?"
      options={[
        ...view.dates.map((index) => ({ value: String(index), name: nameAt(index) })),
        { value: noColumn, name: 'None of these' },
      ]}
      value={choices.withoutDate ? noColumn : chosen}
      error={error}
      onChange={(value) => {
        onChange(chooseDate(source, choices, value === noColumn ? null : Number(value)));
      }}
    />
  );
}

type AgreementQuestionsProps = {
  source: ImportSource;
  choices: ImportChoices;
  view: AgreementView;
  nameAt: (index: number) => string;
  shownQuestions: readonly string[];
  onChange: (choices: ImportChoices) => void;
};

export function AgreementQuestions({
  source,
  choices,
  view,
  nameAt,
  shownQuestions,
  onChange,
}: AgreementQuestionsProps) {
  const findProblem = (question: keyof AgreementProblems) =>
    shownQuestions.includes(question) ? view.problems[question] : undefined;
  const order = view.unclearDate === null ? null : describeOrder(view.unclearDate);
  return (
    <>
      {view.asksPurpose && (
        <Question
          label="What did these people agree to?"
          options={purposes}
          value={choices.purpose}
          error={findProblem('purpose')}
          onChange={(purpose) => {
            onChange(choosePurpose(source, choices, purpose));
          }}
        >
          <div role="status" className={classes['note']}>
            {describePurpose(view, { nameAt, purpose: choices.purpose })}
          </div>
        </Question>
      )}
      {view.dates.length > 0 && (
        <DateQuestion
          choices={choices}
          error={findProblem('date')}
          nameAt={nameAt}
          source={source}
          view={view}
          onChange={onChange}
        />
      )}
      {order !== null && (
        <Question
          label={order.label}
          options={order.options}
          value={choices.order}
          error={findProblem('order')}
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
          error={findProblem('how')}
          value={choices.how}
          onChange={(event) => {
            onChange(chooseHow(choices, event.currentTarget.value));
          }}
        />
      )}
      {view.refusals.length > 0 && (
        <p className={classes['note']}>{describeRefusals(view.refusals.map(nameAt))}</p>
      )}
    </>
  );
}
