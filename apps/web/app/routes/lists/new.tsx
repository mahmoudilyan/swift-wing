import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { newListFailure } from '../../lists/builder/new-list-failures.ts';
import { NewListPage } from '../../lists/builder/new-list-page.tsx';
import { createList, loadBuilder } from '../../lists/builder/new-list.server.ts';
import { readSource } from '../../lists/read-source.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/new';

export const handle: PageHandle = { hidesPhoneTabs: true };

export function meta({ loaderData, location }: Route.MetaArgs) {
  const { into } = loaderData;
  const isCompanies =
    readSource(new URLSearchParams(location.search), into !== null) === 'companies';
  const title = into ? `Find ${isCompanies ? 'companies' : 'people'} for ${into.name}` : 'New list';
  return [{ title: `${title} | Swiftwing` }];
}

export function loader(args: Route.LoaderArgs) {
  return loadBuilder(args);
}

export function action(args: Route.ActionArgs) {
  return createList(args);
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(newListFailure, () => serverAction());
}

export function shouldRevalidate({
  currentUrl,
  defaultShouldRevalidate,
  formAction,
  nextUrl,
}: ShouldRevalidateFunctionArgs) {
  const isOwnAction = formAction?.startsWith('/lists/new') === true;
  const isOtherList = currentUrl.searchParams.get('into') !== nextUrl.searchParams.get('into');
  return defaultShouldRevalidate && (isOwnAction || isOtherList);
}

export default function NewList({ loaderData }: Route.ComponentProps) {
  return <NewListPage key={loaderData.into?.id ?? 'new'} facts={loaderData} />;
}
