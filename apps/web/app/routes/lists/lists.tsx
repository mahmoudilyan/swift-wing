import { Outlet } from 'react-router';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { ListsEmpty } from '../../lists/lists-empty.tsx';
import { ListsPage } from '../../lists/lists-page.tsx';
import { loadLists } from '../../lists/load-lists.server.ts';
import type { Route } from './+types/lists';

export function meta() {
  return [{ title: 'Lists | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  return { page: await loadLists(args), loadedAt: new Date().toISOString() };
}

export function shouldRevalidate({
  defaultShouldRevalidate,
  formAction,
}: ShouldRevalidateFunctionArgs) {
  return formAction?.includes('step=check') === true ? false : defaultShouldRevalidate;
}

export default function Lists({ loaderData: { loadedAt, page } }: Route.ComponentProps) {
  return (
    <>
      {page.totalCount === 0 ? <ListsEmpty /> : <ListsPage loaded={page} loadedAt={loadedAt} />}
      <Outlet />
    </>
  );
}
