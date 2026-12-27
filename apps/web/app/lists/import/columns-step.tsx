import { maximumNameLength } from '@swift-wing/shared';
import type { ImportCheck } from '@swift-wing/shared';
import {
  Button,
  ChoiceCell,
  ColumnHeader,
  DataTable,
  Dialog,
  Notice,
  SelectField,
  TableCell,
  TableRow,
  TextField,
} from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import { formatCount } from '../../format-count.ts';
import { DialogError } from '../../settings/dialog-error.tsx';
import { useMedia } from '../../use-media.ts';
import {
  findImportProblems,
  hasImportProblem,
  listTargets,
  readChosenColumns,
} from './choose-columns.ts';
import type { FileColumn, ImportChoices, ImportList } from './choose-columns.ts';
import classes from './columns-step.module.css';
import { describeImportFailure } from './import-failures.ts';
import { StackedRow, StackedRows } from './stacked-rows.tsx';

type ColumnRow = FileColumn & {
  options: { value: string; label: string }[];
  value: string;
  error: string | undefined;
  onChange: (key: string) => void;
};

const tableLabel = 'Where each column goes';

function describeChoice({ error, header, options, value, onChange }: ColumnRow) {
  return {
    label: `Where ${header} goes`,
    options,
    value,
    error,
    onChange,
    isMuted: value === 'leave-out',
  };
}

function ColumnsTable({ rows }: { rows: readonly ColumnRow[] }) {
  return (
    <DataTable
      label={tableLabel}
      columns={[
        { key: 'header', width: 184 },
        { key: 'example', width: 268 },
        { key: 'target', width: 260 },
      ]}
    >
      <thead>
        <tr>
          <ColumnHeader>In the file</ColumnHeader>
          <ColumnHeader>First row</ColumnHeader>
          <ColumnHeader>Goes to</ColumnHeader>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <TableRow key={row.index}>
            <TableCell look="name">{row.header}</TableCell>
            <TableCell look="note">{row.example}</TableCell>
            <ChoiceCell {...describeChoice(row)} />
          </TableRow>
        ))}
      </tbody>
    </DataTable>
  );
}

function ColumnsList({ rows }: { rows: readonly ColumnRow[] }) {
  return (
    <StackedRows label={tableLabel}>
      {rows.map((row) => (
        <StackedRow key={row.index} title={row.header} note={row.example}>
          <SelectField {...describeChoice(row)} isLabelHidden look="form" />
        </StackedRow>
      ))}
    </StackedRows>
  );
}

function useProblemFocus(attempt: number) {
  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (attempt > 0) {
      fields.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-problem]')?.focus();
    }
  }, [attempt]);
  return fields;
}

type ColumnsStepProps = {
  check: ImportCheck;
  choices: ImportChoices;
  error: string | undefined;
  fileName: string;
  isImporting: boolean;
  list: ImportList | null;
  onBack: () => void;
  onChange: (choices: ImportChoices) => void;
  onClose: () => void;
  onImport: (columns: ReturnType<typeof readChosenColumns>) => void;
};

type RowOptions = Pick<ColumnsStepProps, 'check' | 'choices' | 'onChange'> & {
  existingColumns: ImportList['columns'];
  problems: ReadonlyMap<number, string> | undefined;
};

function listRows({ check, choices, existingColumns, onChange, problems }: RowOptions) {
  return check.columns.map((column, position): ColumnRow => ({
    ...column,
    header: column.header.trim() === '' ? `Column ${column.index + 1}` : column.header,
    options: listTargets(column, existingColumns).map(({ key, label }) => ({ value: key, label })),
    value: choices.keys[position] ?? 'leave-out',
    error: problems?.get(column.index),
    onChange: (key) => {
      onChange({
        ...choices,
        keys: choices.keys.map((other, at) => (at === position ? key : other)),
      });
    },
  }));
}

function ImportError({ error }: { error: string | undefined }) {
  if (error === undefined) {
    return null;
  }
  const { text, title } = describeImportFailure(error);
  return <DialogError error={title}>{text}</DialogError>;
}

function useMapping({ check, choices, list, onImport }: ColumnsStepProps) {
  const [attempt, setAttempt] = useState(0);
  const fields = useProblemFocus(attempt);
  const existingColumns = list?.columns ?? [];
  const chosen = readChosenColumns(check.columns, choices, existingColumns);
  const problems = findImportProblems(chosen, {
    existingColumns,
    name: list === null ? choices.name : null,
  });
  return {
    chosenCount: chosen.length,
    existingColumns,
    fields,
    shown: attempt > 0 ? problems : undefined,
    start: () => {
      if (hasImportProblem(problems)) {
        setAttempt((current) => current + 1);
        return;
      }
      onImport(chosen);
    },
  };
}

type NameFieldProps = Pick<ColumnsStepProps, 'choices' | 'onChange'> & {
  error: string | undefined;
};

function NameField({ choices, error, onChange }: NameFieldProps) {
  return (
    <TextField
      label="List name"
      maxLength={maximumNameLength}
      autoComplete="off"
      error={error}
      value={choices.name}
      onChange={(event) => {
        onChange({ ...choices, name: event.currentTarget.value });
      }}
    />
  );
}

export function ColumnsStep(props: ColumnsStepProps) {
  const { check, choices, error, fileName, isImporting, list, onBack, onChange, onClose } = props;
  const { chosenCount, existingColumns, fields, shown, start } = useMapping(props);
  const Columns = useMedia('(max-width: 47.99em)') ? ColumnsList : ColumnsTable;
  const rowCount = formatCount(check.rowCount, 'row');

  return (
    <Dialog
      isOpen
      startsAt="title"
      width={760}
      title={list === null ? 'Import a CSV' : 'Import leads'}
      note={`${fileName}, ${rowCount}`}
      isBusy={isImporting}
      onClose={onClose}
      footerNote={`${chosenCount} of ${formatCount(check.columns.length, 'column')} will be imported`}
      actions={
        <>
          <Button disabled={isImporting} onClick={onBack}>
            Back
          </Button>
          <Button variant="primary" isBusy={isImporting} onClick={start}>
            {isImporting ? 'Importing' : `Import ${rowCount}`}
          </Button>
        </>
      }
    >
      <div ref={fields} className={classes['fields']}>
        {list === null && <NameField choices={choices} error={shown?.name} onChange={onChange} />}
        {shown?.general.map((message) => (
          <div key={message} data-problem="" tabIndex={-1} className={classes['problem']}>
            <Notice isAnnounced title={message} />
          </div>
        ))}
        <Columns
          rows={listRows({ check, choices, existingColumns, onChange, problems: shown?.columns })}
        />
      </div>
      <ImportError error={isImporting ? undefined : error} />
    </Dialog>
  );
}
