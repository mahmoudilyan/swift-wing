import { maximumLeftOutLists } from '@swift-wing/shared';
import { AmountField, ChoiceRow, SelectField } from '@swift-wing/ui';
import { useId } from 'react';
import { FormNote, FormPart } from '../ads/form-part.tsx';
import { ConnectButton } from '../connect/connect-button.tsx';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';
import { describeCustomerChoice } from './describe-customers.ts';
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

type LeaveOutProps = { form: SignalForm; moments: Moments; returnTo: string };

function CustomersInHubspot({
  form: { change, draft, options },
  moments,
  returnTo,
}: LeaveOutProps) {
  const noteId = useId();
  const { canChoose, connect, isFailed, note } = describeCustomerChoice(
    options.accounts.hubspot,
    moments,
  );
  const isChosen = draft.leaveOutCustomers;
  return (
    <div>
      <ChoiceRow
        label="Customers in HubSpot"
        checked={isChosen}
        disabled={!canChoose && !isChosen}
        describedBy={noteId}
        onChange={(leaveOutCustomers) => {
          change({ leaveOutCustomers });
        }}
      />
      <div className={classes['choiceNote']}>
        <p id={noteId} className={classes['text']} data-failed={isFailed || undefined}>
          {note}
        </p>
        {connect !== undefined && (
          <ConnectButton
            platform="hubspot"
            returnTo={returnTo}
            label={connect === 'Connect' ? 'Connect HubSpot' : `${connect} to HubSpot`}
          >
            {connect}
          </ConnectButton>
        )}
      </div>
    </div>
  );
}

export function LeaveOut(props: LeaveOutProps) {
  const { form } = props;
  const { change, draft, errors } = form;
  return (
    <FormPart title="Leave out">
      <CustomersInHubspot {...props} />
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
