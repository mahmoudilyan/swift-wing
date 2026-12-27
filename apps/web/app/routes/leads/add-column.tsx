import { enrichmentOptionsSchema } from '@swift-wing/shared';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { AddColumnPanel } from '../../leads/panels/add-column-panel.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/add-column';

export const handle: PageHandle = { isOverlay: true };

export function loader(args: Route.LoaderArgs) {
  return loadFromApi(args, {
    path: `/lists/${encodeURIComponent(args.params.listId)}/enrichment-options`,
    schema: enrichmentOptionsSchema,
  });
}

export function shouldRevalidate({ currentUrl, nextUrl }: ShouldRevalidateFunctionArgs) {
  return currentUrl.href === nextUrl.href;
}

export default function AddColumn({ loaderData }: Route.ComponentProps) {
  return <AddColumnPanel loaded={loaderData} />;
}
