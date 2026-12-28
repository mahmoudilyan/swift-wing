import type { FieldReference, WorkflowField } from '@swift-wing/shared';
import { SelectField, TextField } from '@swift-wing/ui';
import type { SelectFieldOption } from '@swift-wing/ui';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import { readTime } from '../builder/read-time.ts';
import { listReferences, readReference, writeReference } from '../builder/references.ts';
import classes from './panel.module.css';

export function Field({ children, name }: { name: string; children: ReactNode }) {
  return <div data-field={name}>{children}</div>;
}

export function Fields({ children }: { children: ReactNode }) {
  return <div className={classes['fields']}>{children}</div>;
}

export function PanelText({ children }: { children: ReactNode }) {
  return <p className={classes['text']}>{children}</p>;
}

type ChoiceFieldProps = {
  label: string;
  options: readonly SelectFieldOption[];
  value: string | null;
  onChange: (value: string) => void;
  error?: string | undefined;
  note?: ReactNode;
  placeholder?: string;
  isLabelHidden?: boolean;
  isSearchable?: boolean;
  disabled?: boolean;
  onSearch?: (search: string) => void;
};

export function ChoiceField(props: ChoiceFieldProps) {
  return <SelectField {...props} look="form" />;
}

type ReferenceFieldProps = Pick<ChoiceFieldProps, 'error' | 'isLabelHidden' | 'label'> & {
  fields: readonly WorkflowField[];
  reference: FieldReference | null | undefined;
  onChange: (reference: FieldReference) => void;
};

export function ReferenceField({ fields, onChange, reference, ...rest }: ReferenceFieldProps) {
  const { startList } = useBuilderPage();
  return (
    <ChoiceField
      {...rest}
      isSearchable
      placeholder="Choose a column"
      options={listReferences({ fields, list: startList, chosen: reference })}
      value={reference === null || reference === undefined ? null : writeReference(reference)}
      onChange={(text) => {
        const next = readReference(text);
        if (next !== null) {
          onChange(next);
        }
      }}
    />
  );
}

type ListFieldProps = Pick<ChoiceFieldProps, 'error' | 'note'> & {
  sheetId: string | null;
  onChange: (sheetId: string | null) => void;
  canBeAny?: boolean;
  lists?: readonly { id: string; name: string }[];
};

const anyList = 'any';

export function ListField({ canBeAny = false, lists, onChange, sheetId, ...rest }: ListFieldProps) {
  const { options } = useBuilderPage();
  const choices = (lists ?? options.lists).map(({ id, name }) => ({ value: id, label: name }));
  const isGone = sheetId !== null && !choices.some(({ value }) => value === sheetId);
  return (
    <Field name="sheetId">
      <ChoiceField
        {...rest}
        label="List"
        placeholder={isGone ? 'A deleted list' : 'Choose a list'}
        isSearchable
        options={canBeAny ? [{ value: anyList, label: 'Any list' }, ...choices] : choices}
        value={isGone ? null : (sheetId ?? (canBeAny ? anyList : null))}
        onChange={(value) => {
          onChange(value === anyList ? null : value);
        }}
      />
    </Field>
  );
}

type TimeFieldProps = { time: string; onChange: (time: string) => void };

export function TimeField({ onChange, time }: TimeFieldProps) {
  const [typed, setTyped] = useState<string | null>(null);

  function settle() {
    const read = typed === null ? undefined : readTime(typed);
    if (read !== undefined && read !== time) {
      onChange(read);
    }
    setTyped(null);
  }

  return (
    <TextField
      label="Time"
      autoComplete="off"
      placeholder="08:00"
      value={typed ?? time}
      onChange={({ currentTarget }) => {
        setTyped(currentTarget.value);
        const { value } = currentTarget;
        if (/^\d{2}:\d{2}$/u.test(value) && readTime(value) !== undefined) {
          onChange(value);
        }
      }}
      onBlur={settle}
      onKeyDown={({ key }) => {
        if (key === 'Enter') {
          settle();
        }
      }}
    />
  );
}

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function nameWeekday(weekday: number) {
  return weekdays[weekday - 1] ?? '';
}

type WeekdayFieldProps = { weekday: number; onChange: (weekday: number) => void };

export function WeekdayField({ onChange, weekday }: WeekdayFieldProps) {
  return (
    <ChoiceField
      label="Day"
      options={weekdays.map((label, index) => ({ value: String(index + 1), label }))}
      value={String(weekday)}
      onChange={(value) => {
        onChange(Number(value));
      }}
    />
  );
}

export function TimeZoneField() {
  const { definition, edits, problems } = useBuilderPage();
  const { timeZone } = definition;
  const zones = new Set([timeZone, 'UTC', ...Intl.supportedValuesOf('timeZone')]);
  return (
    <Field name="timeZone">
      <ChoiceField
        label="Time zone"
        isSearchable
        options={Array.from(zones, (zone) => ({ value: zone, label: zone.replaceAll('_', ' ') }))}
        value={timeZone}
        error={problems.errorOf(null, 'timeZone')}
        onChange={edits.changeTimeZone}
      />
    </Field>
  );
}
