import { listPageSchema, listPageSize } from '@swift-wing/shared';
import { redirect } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { loadFromApi } from '../call-api.server.ts';
import { readListView, writeListView } from './list-view.ts';

export async function loadLists(args: LoaderFunctionArgs) {
  const view = readListView(args.url.search);
  const page = await loadFromApi(args, {
    path: `/lists${writeListView(view)}`,
    schema: listPageSchema,
  });
  if (page.lists.length === 0 && page.matchCount > 0) {
    const last = Math.ceil(page.matchCount / listPageSize);
    throw redirect(`${args.url.pathname}${writeListView({ ...view, page: last })}`);
  }
  return page;
}
