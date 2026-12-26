import { Container, Divider, Stack, Title } from '@mantine/core';
import { maximumFileSize } from '@swift-wing/shared';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import { requireToken } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { EmptyTableForm } from '../../components/empty-table-form.tsx';
import { FileChooser } from '../../components/file-chooser.tsx';
import { FocusedTitle } from '../../components/focused-title.tsx';
import { ImportForm } from '../../components/import-form.tsx';
import { createEmptyTable, importFile, previewFile } from '../../create-table.server.ts';
import { describeSendFailure } from '../../send-failures.ts';
import type { Route } from './+types/new';

export function meta() {
  return [{ title: 'New table | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  await requireToken(args);
  return null;
}

export async function action(args: Route.ActionArgs) {
  switch (args.url.searchParams.get('step')) {
    case 'preview':
      return previewFile(args);
    case 'import':
      return importFile(args);
    default:
      return createEmptyTable(args);
  }
}

export function clientAction({ serverAction, url }: Route.ClientActionArgs) {
  const failure = describeSendFailure(url.searchParams.get('step'));
  return catchSendFailure(failure, () => serverAction());
}

type PreviewAnswer = Awaited<ReturnType<typeof previewFile>>;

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
  const previewer = useFetcher<typeof previewFile>();
  const [file, setFile] = useState<File | null>(null);
  const [hasReturned, setHasReturned] = useState(false);
  const isChecking = previewer.state !== 'idle';
  const answer = isChecking ? undefined : findAnswer(file, previewer.data);

  async function chooseFile(chosen: File | null) {
    if (chosen === null || chosen.size > maximumFileSize) {
      setFile(chosen);
      return;
    }
    const body = new FormData();
    body.set('file', chosen);
    const checked = previewer.submit(body, {
      action: '/tables/new?step=preview',
      encType: 'multipart/form-data',
      flushSync: true,
      method: 'post',
    });
    setFile(chosen);
    await checked;
  }

  if (file !== null && answer?.value !== undefined) {
    return (
      <Container component="main" size="xl" py="xl">
        <ImportForm
          file={file}
          preview={answer.value}
          onCancel={() => {
            setFile(null);
            setHasReturned(true);
          }}
        />
      </Container>
    );
  }

  return (
    <Container component="main" size="sm" py="xl">
      <Stack gap="xl">
        {hasReturned ? <FocusedTitle>New table</FocusedTitle> : <Title order={1}>New table</Title>}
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
