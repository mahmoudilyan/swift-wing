import type { LookupOutput, WorkflowStart } from '@swift-wing/shared';
import { Button, Checkbox, PanelSection, SidePanel, StepChoice } from '@swift-wing/ui';
import { useBuilderPage } from '../builder/builder-context.ts';
import { createStart, listStartChoices } from '../builder/step-choices.ts';
import {
  ChoiceField,
  Fields,
  ListField,
  PanelText,
  TimeField,
  TimeZoneField,
  WeekdayField,
} from './fields.tsx';
import classes from './panel.module.css';
import { SignalStartSettings } from './signal-start-settings.tsx';

type StartOf<Type extends WorkflowStart['type']> = Extract<WorkflowStart, { type: Type }>;
type SettingsProps<Type extends WorkflowStart['type']> = { start: StartOf<Type> };

export function ChooseStartPanel() {
  const { close, definition, edits, open } = useBuilderPage();
  return (
    <SidePanel
      covers="phone"
      title="What starts it?"
      note="Every workflow has one start"
      onClose={close}
    >
      {listStartChoices().map(({ choices, title }) => (
        <PanelSection key={title} isCompact title={title}>
          <div className={classes['choices']} data-field="type">
            {choices.map(({ type, ...choice }) => (
              <StepChoice
                key={type}
                {...choice}
                onClick={() => {
                  edits.changeStart(createStart(type, definition.start));
                  open({ kind: 'start' });
                }}
              />
            ))}
          </div>
        </PanelSection>
      ))}
    </SidePanel>
  );
}

const outputs: { value: LookupOutput; label: string }[] = [
  { value: 'work_email', label: 'Work email' },
  { value: 'phone_number', label: 'Phone' },
  { value: 'company_domain', label: 'Company domain' },
  { value: 'job_title', label: 'Job title' },
];

function StartList({ canBeAny = false }: { canBeAny?: boolean }) {
  const { definition, edits, problems } = useBuilderPage();
  const { start } = definition;
  return (
    start !== null &&
    start.type !== 'signal_happens' && (
      <ListField
        canBeAny={canBeAny}
        sheetId={start.sheetId}
        error={problems.errorOf(null, 'sheetId')}
        onChange={(sheetId) => {
          edits.changeStart({ ...start, sheetId });
        }}
      />
    )
  );
}

function LookupSettings({ start }: SettingsProps<'value_found' | 'lookup_finds_nothing'>) {
  const { edits } = useBuilderPage();
  return (
    <>
      <ChoiceField
        label="Column"
        options={outputs}
        value={start.output}
        onChange={(value) => {
          const output = outputs.find((option) => option.value === value)?.value ?? start.output;
          edits.changeStart(
            start.type === 'value_found'
              ? { ...start, output, verifiedOnly: output === 'work_email' && start.verifiedOnly }
              : { ...start, output },
          );
        }}
      />
      <StartList canBeAny />
      {start.type === 'value_found' && start.output === 'work_email' && (
        <Checkbox
          label="Only verified emails"
          checked={start.verifiedOnly}
          onChange={(verifiedOnly) => {
            edits.changeStart({ ...start, verifiedOnly });
          }}
        />
      )}
    </>
  );
}

const repeats = [
  { value: 'day', label: 'Every day' },
  { value: 'week', label: 'Every week' },
  { value: 'month', label: 'Every month' },
];
const monthDays = [
  ...Array.from({ length: 28 }, (_, index) => ({
    value: String(index + 1),
    label: `Day ${index + 1}`,
  })),
  { value: 'last', label: 'The last day' },
];

type Every = StartOf<'schedule'>['every'];

function createEvery(unit: string): Every {
  if (unit === 'week') {
    return { unit, weekday: 1 };
  }
  return unit === 'month' ? { unit, day: 1 } : { unit: 'day' };
}

function RepeatDay({ every, onChange }: { every: Every; onChange: (every: Every) => void }) {
  if (every.unit === 'day') {
    return null;
  }
  return every.unit === 'week' ? (
    <WeekdayField
      weekday={every.weekday}
      onChange={(weekday) => {
        onChange({ ...every, weekday });
      }}
    />
  ) : (
    <ChoiceField
      label="Day"
      options={monthDays}
      value={String(every.day)}
      onChange={(value) => {
        onChange({ ...every, day: value === 'last' ? value : Number(value) });
      }}
    />
  );
}

function ScheduleSettings({ start }: SettingsProps<'schedule'>) {
  const { edits } = useBuilderPage();
  return (
    <>
      <StartList />
      <ChoiceField
        label="Repeat"
        options={repeats}
        value={start.every.unit}
        onChange={(unit) => {
          edits.changeStart({ ...start, every: createEvery(unit) });
        }}
      />
      <RepeatDay
        every={start.every}
        onChange={(every) => {
          edits.changeStart({ ...start, every });
        }}
      />
      <TimeField
        time={start.time}
        onChange={(time) => {
          edits.changeStart({ ...start, time });
        }}
      />
      <TimeZoneField />
      <ChoiceField
        label="Which leads"
        options={[
          { value: 'all', label: 'Every lead in the list' },
          { value: 'new', label: 'Only leads that joined since the last time' },
        ]}
        value={start.leads}
        onChange={(leads) => {
          edits.changeStart({ ...start, leads: leads === 'new' ? 'new' : 'all' });
        }}
      />
    </>
  );
}

function StartSettings({ start }: { start: Exclude<WorkflowStart, { type: 'signal_happens' }> }) {
  switch (start.type) {
    case 'lead_joins_list':
      return (
        <>
          <StartList />
          <PanelText>
            Leads that join from now on. The ones already in it don&apos;t start.
          </PanelText>
        </>
      );
    case 'value_found':
    case 'lookup_finds_nothing':
      return <LookupSettings start={start} />;
    case 'schedule':
      return <ScheduleSettings start={start} />;
    case 'by_hand':
      return (
        <>
          <StartList canBeAny />
          <PanelText>Open a list, select leads, and choose Send through a workflow.</PanelText>
        </>
      );
  }
}

export function StartPanel({ start }: { start: WorkflowStart }) {
  const { close, open } = useBuilderPage();
  const words = listStartChoices()
    .flatMap(({ choices }) => choices)
    .find(({ type }) => type === start.type);
  return (
    <SidePanel
      covers="phone"
      title={words?.name ?? ''}
      note={start.type === 'signal_happens' ? 'Starts once for each company' : words?.note}
      onClose={close}
    >
      {start.type === 'signal_happens' ? (
        <SignalStartSettings start={start} />
      ) : (
        <PanelSection>
          <Fields>
            <StartSettings start={start} />
          </Fields>
        </PanelSection>
      )}
      <PanelSection>
        <div className={classes['stepButtons']}>
          <Button
            variant="quiet"
            icon="retry"
            onClick={() => {
              open({ kind: 'choose-start' });
            }}
          >
            Change start
          </Button>
        </div>
      </PanelSection>
    </SidePanel>
  );
}
