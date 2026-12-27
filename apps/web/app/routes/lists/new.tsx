import { maximumFileSize } from '@swift-wing/shared';
import { CrumbLink, Page, PageBar } from '@swift-wing/ui';
import { useState } from 'react';
import { Link, useFetcher } from 'react-router';
import { requireToken } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { EmptyListForm } from '../../components/empty-list-form.tsx';
import { FileChooser } from '../../components/file-chooser.tsx';
import { ImportForm } from '../../components/import-form.tsx';
import { PageBody } from '../../components/page-body.tsx';
import { createEmptyList, importFile, previewFile } from '../../create-list.server.ts';
import { describeSendFailure } from '../../send-failures.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import { useTitleFocus } from '../../use-title-focus.ts';
import type { Route } from './+types/new';

export const handle: PageHandle = { hidesPhoneTabs: true };

export function meta() {
  return [{ title: 'New list | Swiftwing' }];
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
      return createEmptyList(args);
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

export default function NewList({ actionData }: Route.ComponentProps) {
  const previewer = useFetcher<typeof previewFile>();
  const [file, setFile] = useState<File | null>(null);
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
      action: '/lists/new?step=preview',
      encType: 'multipart/form-data',
      flushSync: true,
      method: 'post',
    });
    setFile(chosen);
    await checked;
  }

  const preview = file === null ? undefined : answer?.value;
  const title = preview === undefined ? 'New list' : 'Check your columns';
  useTitleFocus(title);

  return (
    <Page>
      <PageBar
        title={title}
        parent={
          <CrumbLink component={Link} to="/lists">
            Lists
          </CrumbLink>
        }
      />
      {file !== null && preview !== undefined ? (
        <PageBody>
          <ImportForm
            file={file}
            preview={preview}
            onCancel={() => {
              setFile(null);
            }}
          />
        </PageBody>
      ) : (
        <PageBody isNarrow>
          <FileChooser
            error={answer?.error}
            file={file}
            isChecking={isChecking}
            onChoose={(chosen) => void chooseFile(chosen)}
          />
          <EmptyListForm error={actionData?.error} />
        </PageBody>
      )}
    </Page>
  );
}
