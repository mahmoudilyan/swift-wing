import { leadPageSchema, leadPageSize, listHeadSchema, writeLeadView } from '@swift-wing/shared';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { readView } from '../../leads/list-address.ts';
import { ListView } from '../../leads/list-view.tsx';
import type { Route } from './+types/list';

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData.head.name} | Swiftwing` }];
}

export async function loader(args: Route.LoaderArgs) {
  const list = `/lists/${encodeURIComponent(args.params.listId)}`;
  const view = readView(args.url.searchParams);
  const rows = new URLSearchParams([...writeLeadView(view), ['limit', String(leadPageSize)]]);
  const [head, page] = await Promise.all([
    loadFromApi(args, { path: list, schema: listHeadSchema }),
    loadFromApi(args, { path: `${list}/rows?${rows.toString()}`, schema: leadPageSchema }),
  ]);
  return { head, page, view, loadedAt: Date.now() };
}

export function shouldRevalidate({
  currentParams,
  currentUrl,
  defaultShouldRevalidate,
  formAction,
  nextParams,
  nextUrl,
}: ShouldRevalidateFunctionArgs) {
  if (formAction !== undefined) {
    return defaultShouldRevalidate && !formAction.includes('step=check');
  }
  return currentParams['listId'] !== nextParams['listId'] || currentUrl.href === nextUrl.href;
}

export default function List({ loaderData }: Route.ComponentProps) {
  return <ListView key={loaderData.head.id} loaded={loaderData} />;
}
