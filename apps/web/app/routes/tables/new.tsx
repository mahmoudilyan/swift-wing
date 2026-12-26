import { Container, Divider, Stack, Title } from '@mantine/core';
import { createdSheetSchema, maximumFileSize } from '@swift-wing/shared';
import { useState } from 'react';
import { redirect, useFetcher } from 'react-router';
import { requireToken, submitToApi } from '../../call-api.server.ts';
import { EmptyTableForm } from '../../components/empty-table-form.tsx';
import { FileChooser } from '../../components/file-chooser.tsx';
import { ImportForm } from '../../components/import-form.tsx';
import type { Route } from './+types/new';
import type { action as previewAction } from './preview.ts';

export function meta() {
  return [{ title: 'New table | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  await requireToken(args);
  return null;
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const { error, value } = await submitToApi(args, {
    path: '/sheets',
    schema: createdSheetSchema,
    init: {
      body: JSON.stringify({ name: form.get('name') }),
      headers: { 'content-type': 'application/json' },
    },
  });
  if (error !== undefined) {
    return { error };
  }
  return redirect(`/tables/${value.id}`);
}

type PreviewAnswer = Awaited<ReturnType<typeof previewAction>>;

function findAnswer(
  file: File | null,
  answer: PreviewAnswer | undefined,
): PreviewAnswer | undefined {
  if (file === null) {
    return undefined;
  }
  return file.size > maximumFileSize
    ? { error: 'The file is larger than 25 MB. Split it into smaller files.' }
    : answer;
}

export default function NewTable({ actionData }: Route.ComponentProps) {
  const previewer = useFetcher<typeof previewAction>();
  const [file, setFile] = useState<File | null>(null);
  const isChecking = previewer.state !== 'idle';
  const answer = isChecking ? undefined : findAnswer(file, previewer.data);

  async function chooseFile(chosen: File | null) {
    setFile(chosen);
    if (chosen === null || chosen.size > maximumFileSize) {
      return;
    }
    const body = new FormData();
    body.set('file', chosen);
    await previewer.submit(body, {
      action: '/tables/new/preview',
      encType: 'multipart/form-data',
      method: 'post',
    });
  }

  if (file !== null && answer?.value !== undefined) {
    return (
      <Container component="main" size="xl" py="xl">
        <ImportForm
          file={file}
          preview={answer.value}
          onCancel={() => {
            setFile(null);
          }}
        />
      </Container>
    );
  }

  return (
    <Container component="main" size="sm" py="xl">
      <Stack gap="xl">
        <Title order={1}>New table</Title>
        <FileChooser
          error={answer?.error}
          file={file}
          isChecking={isChecking}
          onChoose={(chosen) => void chooseFile(chosen)}
        />
        <Divider label="or" />
        <EmptyTableForm error={actionData?.error} />
      </Stack>
    </Container>
  );
}
