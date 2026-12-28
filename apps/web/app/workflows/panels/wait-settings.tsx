import type { WorkflowStep } from '@swift-wing/shared';
import { AmountField, PanelSection, TextField } from '@swift-wing/ui';
import { useBuilderPage } from '../builder/builder-context.ts';
import {
  ChoiceField,
  Field,
  Fields,
  PanelText,
  TimeField,
  TimeZoneField,
  WeekdayField,
  nameWeekday,
} from './fields.tsx';
import classes from './panel.module.css';

type WaitStep = Extract<WorkflowStep, { type: 'wait' }>;
type Until = WaitStep['until'];
type UntilProps<Kind extends Until['kind']> = {
  until: Extract<Until, { kind: Kind }>;
  error: string | undefined;
  onChange: (until: Until) => void;
};

const longest = 999;
const kinds = [
  { value: 'duration', label: 'For a time' },
  { value: 'weekday', label: 'Until a weekday' },
  { value: 'date', label: 'Until a date' },
];
const units = [
  { value: 'minutes', label: 'minutes' },
  { value: 'hours', label: 'hours' },
  { value: 'days', label: 'days' },
] as const;

const dayMs = 86_400_000;

function createUntil(kind: string, now: Date): Until {
  switch (kind) {
    case 'weekday':
      return { kind, weekday: 1, time: '08:00' };
    case 'date':
      return {
        kind,
        date: new Date(now.getTime() + dayMs).toISOString().slice(0, 10),
        time: '08:00',
      };
    default:
      return { kind: 'duration', amount: 1, unit: 'days' };
  }
}

function DurationFields({ error, onChange, until }: UntilProps<'duration'>) {
  return (
    <div className={classes['row']}>
      <div data-narrow="">
        <AmountField
          label="Amount"
          max={longest}
          value={until.amount}
          error={error}
          onChange={(amount) => {
            onChange({ ...until, amount: Math.max(1, amount ?? 1) });
          }}
        />
      </div>
      <ChoiceField
        label="Unit"
        options={units}
        value={until.unit}
        onChange={(value) => {
          const unit = units.find((option) => option.value === value)?.value ?? until.unit;
          onChange({ ...until, unit });
        }}
      />
    </div>
  );
}

function WeekdayFields({ onChange, until }: UntilProps<'weekday'>) {
  const day = nameWeekday(until.weekday);
  return (
    <>
      <WeekdayField
        weekday={until.weekday}
        onChange={(weekday) => {
          onChange({ ...until, weekday });
        }}
      />
      <TimeField
        time={until.time}
        onChange={(time) => {
          onChange({ ...until, time });
        }}
      />
      <TimeZoneField />
      <PanelText>
        {`A lead that arrives on ${day} after ${until.time} waits until next ${day}.`}
      </PanelText>
    </>
  );
}

function DateFields({ error, onChange, until }: UntilProps<'date'>) {
  return (
    <>
      <TextField
        type="date"
        label="Day"
        value={until.date}
        error={error}
        onChange={({ currentTarget: { value } }) => {
          if (value !== '') {
            onChange({ ...until, date: value });
          }
        }}
      />
      <TimeField
        time={until.time}
        onChange={(time) => {
          onChange({ ...until, time });
        }}
      />
      <TimeZoneField />
      <PanelText>A lead that arrives later goes straight on.</PanelText>
    </>
  );
}

export function WaitSettings({ step }: { step: WaitStep }) {
  const { clock, edits, problems } = useBuilderPage();
  const { until } = step;
  const shared = {
    error: problems.errorOf(step.id, 'until'),
    onChange: (next: Until) => {
      edits.changeStep({ ...step, until: next });
    },
  };
  return (
    <PanelSection>
      <Fields>
        <ChoiceField
          label="Wait"
          options={kinds}
          value={until.kind}
          onChange={(kind) => {
            shared.onChange(createUntil(kind, clock.now));
          }}
        />
        <Field name="until">
          <Fields>
            {until.kind === 'duration' && <DurationFields until={until} {...shared} />}
            {until.kind === 'weekday' && <WeekdayFields until={until} {...shared} />}
            {until.kind === 'date' && <DateFields until={until} {...shared} />}
          </Fields>
        </Field>
      </Fields>
    </PanelSection>
  );
}
