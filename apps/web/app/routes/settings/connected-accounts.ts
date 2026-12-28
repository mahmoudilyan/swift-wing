import { redirect } from 'react-router';
import { accountsAddress } from '../../connect/sign-in-end.ts';
import type { Route } from './+types/connected-accounts';

export function loader({ params, url }: Route.LoaderArgs) {
  const rest = /^connect\/[\w-]+$/.exec(params['*']);
  const path = rest === null ? accountsAddress : `${accountsAddress}/${rest[0]}`;
  return redirect(`${path}${url.search}`, 301);
}
