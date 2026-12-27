import { useLocation, useNavigate } from 'react-router';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { requireToken } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { ImportDialog } from '../../lists/import/import-dialog.tsx';
import { checkFailure, importFailure } from '../../lists/import/import-failures.ts';
import { ResultStep } from '../../lists/import/result-step.tsx';
import {
  checkFile,
  importFile,
  loadImportList,
  loadImportResult,
} from '../../lists/import/send-import.server.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/import';

export const handle: PageHandle = { isOverlay: true };

function readAddress({ listId }: { listId?: string | undefined }) {
  return listId === undefined ? '/lists' : `/lists/${listId}`;
}

export function meta() {
  return [{ title: 'Import a CSV | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { importId, listId } = args.params;
  if (importId !== undefined) {
    return { list: null, finished: { importId, result: await loadImportResult(args, importId) } };
  }
  if (listId === undefined) {
    await requireToken(args);
    return { list: null, finished: null };
  }
  return { list: await loadImportList(args, listId), finished: null };
}

export function action(args: Route.ActionArgs) {
  return args.url.searchParams.get('step') === 'check'
    ? checkFile(args, args.params.listId)
    : importFile(args, `${readAddress(args.params)}/import`);
}

export function clientAction({ serverAction, url }: Route.ClientActionArgs) {
  const isCheck = url.searchParams.get('step') === 'check';
  return catchSendFailure<unknown>(isCheck ? checkFailure : importFailure, () => serverAction());
}

export function shouldRevalidate({
  defaultShouldRevalidate,
  formAction,
}: ShouldRevalidateFunctionArgs) {
  return formAction?.includes('step=') === true ? false : defaultShouldRevalidate;
}

export default function ImportLeads({
  loaderData: { finished, list },
  params,
}: Route.ComponentProps) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const address = readAddress(params);
  const close = () => void navigate({ pathname: address, search }, { preventScrollReset: true });
  return finished === null ? (
    <ImportDialog action={`${address}/import`} list={list} onClose={close} />
  ) : (
    <ResultStep {...finished} onClose={close} />
  );
}
