import { findColumnProblems, maximumNameLength } from '@swift-wing/shared';
import type { ImportPreview } from '@swift-wing/shared';
import { Button, Notice, TextField } from '@swift-wing/ui';
import { useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { useFetcher } from 'react-router';
import type { importFile } from '../create-list.server.ts';
import { formatCount } from '../format-count.ts';
import classes from './form-part.module.css';
import { PreviewTable } from './preview-table.tsx';
import type { EditedColumn } from './preview-table.tsx';

type ImportFormProps = {
  file: File;
  onCancel: () => void;
  preview: ImportPreview;
};

function suggestName(fileName: string) {
  return fileName.replace(/\.[^.]*$/, '').slice(0, maximumNameLength);
}

function describeRows({ importableCount, rejectedCount }: ImportPreview) {
  const importable = `${formatCount(importableCount, 'row')} can be imported.`;
  return rejectedCount === 0
    ? importable
    : `${importable} ${formatCount(rejectedCount, 'row')} will be rejected and listed after the import.`;
}

export function ImportForm({ file, onCancel, preview }: ImportFormProps) {
  const form = useRef<HTMLFormElement>(null);
  const fetcher = useFetcher<typeof importFile>();
  const [requestId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(() => suggestName(file.name));
  const [columns, setColumns] = useState<EditedColumn[]>(() =>
    preview.columns.map((column, index) => ({ index, name: column, isIncluded: true })),
  );
  const included = columns.filter(({ isIncluded }) => isIncluded);
  const problems = findColumnProblems(included);
  const nameProblem = name.trim() === '' ? 'Enter a list name.' : undefined;

  function changeColumn(changed: EditedColumn) {
    setColumns((current) =>
      current.map((column) => (column.index === changed.index ? changed : column)),
    );
  }

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    const invalidField = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (invalidField) {
      invalidField.focus();
      return;
    }
    if (included.length === 0) {
      return;
    }
    const body = new FormData();
    body.set('requestId', requestId);
    body.set('name', name);
    body.set(
      'columns',
      JSON.stringify(included.map((column) => ({ index: column.index, name: column.name }))),
    );
    body.set('file', file);
    await fetcher.submit(body, {
      action: '/lists/new?step=import',
      encType: 'multipart/form-data',
      method: 'post',
    });
  }

  const isBusy = fetcher.state !== 'idle';
  return (
    <form
      ref={form}
      noValidate
      className={classes['root']}
      onSubmit={(event) => void submit(event)}
    >
      <p>
        {file.name}: {describeRows(preview)}
      </p>
      <TextField
        label="List name"
        maxLength={maximumNameLength}
        {...(nameProblem === undefined ? {} : { error: nameProblem })}
        value={name}
        onChange={(event) => {
          setName(event.currentTarget.value);
        }}
      />
      <PreviewTable
        columns={columns}
        onColumnChange={changeColumn}
        problems={problems}
        rows={preview.rows}
      />
      {included.length === 0 && <Notice isAnnounced title="Include at least one column." />}
      {!isBusy && fetcher.data?.error !== undefined && (
        <Notice isAnnounced title="The import did not finish">
          {fetcher.data.error}
        </Notice>
      )}
      <div className={classes['buttons']}>
        <Button type="submit" variant="primary" isBusy={isBusy}>
          {isBusy ? 'Importing' : 'Import'}
        </Button>
        <Button size="action" disabled={isBusy} onClick={onCancel}>
          Choose another file
        </Button>
      </div>
    </form>
  );
}
