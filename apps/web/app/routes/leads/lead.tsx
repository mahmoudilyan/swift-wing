import { leadDetailSchema } from '@swift-wing/shared';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { leadPath } from '../../leads/lead-path.server.ts';
import { LeadPanel } from '../../leads/panels/lead-panel.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/lead';

export const handle: PageHandle = { hidesPhoneTabs: true, isOverlay: true };

export function loader(args: Route.LoaderArgs) {
  return loadFromApi(args, { path: leadPath(args.params), schema: leadDetailSchema });
}

export function shouldRevalidate({
  currentParams,
  currentUrl,
  nextParams,
  nextUrl,
}: ShouldRevalidateFunctionArgs) {
  return currentParams['leadId'] !== nextParams['leadId'] || currentUrl.href === nextUrl.href;
}

export default function OpenLead({ loaderData }: Route.ComponentProps) {
  return <LeadPanel loaded={loaderData} />;
}
