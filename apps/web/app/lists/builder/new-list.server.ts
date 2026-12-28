import { createdSchema, listBuilderSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { forwardBody, loadFromApi, submitToApi } from '../../call-api.server.ts';
import { newListFailure } from './new-list-failures.ts';

export function loadBuilder(args: LoaderFunctionArgs) {
  const into = args.url.searchParams.get('into');
  const search = into === null ? '' : `?${new URLSearchParams({ into }).toString()}`;
  return loadFromApi(args, { path: `/lists/builder${search}`, schema: listBuilderSchema });
}

export async function createList(args: ActionFunctionArgs) {
  const into = args.url.searchParams.get('into');
  const added = args.url.searchParams.get('source') === 'companies' ? 'companies' : 'people';
  const answer = await submitToApi(args, {
    failure: newListFailure,
    path: into === null ? '/lists' : `/lists/${encodeURIComponent(into)}/${added}`,
    schema: createdSchema,
    init: forwardBody(args.request),
  });
  if (answer.error !== undefined) {
    return { error: answer.error, code: answer.code };
  }
  return redirect(`/lists/${into ?? answer.value.id}`);
}
