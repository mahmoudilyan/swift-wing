import { maximumLeftOutLists } from '@swift-wing/shared';
import { AmountField, ChoiceRow, SelectField } from '@swift-wing/ui';
import { FormNote, FormPart } from '../ads/form-part.tsx';
import { formatNumber } from '../format-count.ts';
import classes from './signal-form.module.css';
import type { SignalForm } from './use-signal-form.ts';

const mostShown = 5;

function describeCompanies(count: number) {
  return `${formatNumber(count)} ${count === 1 ? 'company' : 'companies'}`;
}

function LeftOutLists({ form: { change, draft, options } }: { form: SignalForm }) {
  const { leaveOutSheetIds: chosen, listId } = draft;
  const candidates = options.lists.filter(({ id }) => id !== listId || chosen.includes(id));
  const shown = candidates.filter(({ id }, index) => index < mostShown || chosen.includes(id));
  const others = candidates.filter((list) => !shown.includes(list));
  const isFull = chosen.length >= maximumLeftOutLists;
  return (
    <>
      {shown.map(({ companyCount, id, name }) => (
        <ChoiceRow
          key={id}
          label={`Companies in ${name}`}
          count={describeCompanies(companyCount)}
          checked={chosen.includes(id)}
          disabled={isFull && !chosen.includes(id)}
          onChange={(isChosen) => {
            change({
              leaveOutSheetIds: isChosen ? [...chosen, id] : chosen.filter((other) => other !== id),
            });
          }}
        />
      ))}
      {others.length > 0 && (
        <SelectField
          key={chosen.join(' ')}
          label="Leave out another list"
          isLabelHidden
          look="form"
          isSearchable
          placeholder="Leave out another list"
          options={others.map(({ id, name }) => ({ value: id, label: name }))}
          value={null}
          disabled={isFull}
          onChange={(id) => {
            change({ leaveOutSheetIds: [...chosen, id] });
          }}
        />
      )}
    </>
  );
}

export function LeaveOut({ form }: { form: SignalForm }) {
  const { change, draft, errors } = form;
  return (
    <FormPart title="Leave out">
      <LeftOutLists form={form} />
      <div className={classes['number']} data-problem={errors.restDays !== undefined || undefined}>
        <span className={classes['numberName']}>Companies acted on in the last</span>
        <AmountField
          label="Leave a company out after it was acted on, for"
          isLabelHidden
          unit={draft.restDays === 1 ? 'day' : 'days'}
          value={draft.restDays}
          error={errors.restDays}
          onChange={(restDays) => {
            change({ restDays });
          }}
        />
      </div>
      <FormNote>
        Your own websites and everybody marked as do not contact are always left out.
      </FormNote>
    </FormPart>
  );
}
