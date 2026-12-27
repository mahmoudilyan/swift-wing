import { Alert, Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { findColumnProblems, maximumNameLength } from '@swift-wing/shared';
import type { ImportPreview } from '@swift-wing/shared';
import { useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { useFetcher } from 'react-router';
import type { importFile } from '../create-table.server.ts';
import { formatCount } from '../format-count.ts';
import { FocusedTitle } from './focused-title.tsx';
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
  const [name, setName] = useState(() => suggestName(file.name));
  const [columns, setColumns] = useState<EditedColumn[]>(() =>
    preview.columns.map((column, index) => ({ index, name: column, isIncluded: true })),
  );
  const included = columns.filter(({ isIncluded }) => isIncluded);
  const problems = findColumnProblems(included);
  const nameProblem = name.trim() === '' ? 'Enter a table name.' : undefined;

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
    body.set('name', name);
    body.set(
      'columns',
      JSON.stringify(included.map((column) => ({ index: column.index, name: column.name }))),
    );
    body.set('file', file);
    await fetcher.submit(body, {
      action: '/tables/new?step=import',
      encType: 'multipart/form-data',
      method: 'post',
    });
  }

  return (
    <form ref={form} noValidate onSubmit={(event) => void submit(event)}>
      <Stack>
        <FocusedTitle>Check your columns</FocusedTitle>
        <Text style={{ overflowWrap: 'anywhere' }}>
          {file.name}: {describeRows(preview)}
        </Text>
        <TextInput
          label="Table name"
          maw={480}
          maxLength={maximumNameLength}
          error={nameProblem}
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
        {included.length === 0 && <Alert role="alert">Include at least one column.</Alert>}
        {fetcher.state === 'idle' && fetcher.data?.error !== undefined && (
          <Alert role="alert" color="red" title="The import did not finish">
            {fetcher.data.error}
          </Alert>
        )}
        <Group>
          <Button type="submit" loading={fetcher.state !== 'idle'}>
            Import
          </Button>
          <Button variant="default" disabled={fetcher.state !== 'idle'} onClick={onCancel}>
            Choose another file
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
