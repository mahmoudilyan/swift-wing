import { trackedSignalsSchema } from '@swift-wing/shared';
import { Page } from '@swift-wing/ui';
import { useSearchParams } from 'react-router';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { TrackedPage } from '../../signals/tracked-page.tsx';
import { readTrackedView } from '../../signals/tracked-view.ts';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/tracked';

export function meta() {
  return [{ title: 'What you track | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const tracked = await loadFromApi(args, {
    path: '/signals/tracked',
    schema: trackedSignalsSchema,
  });
  return { loadedAt: Date.now(), tracked };
}

export function shouldRevalidate({ currentUrl, nextUrl }: ShouldRevalidateFunctionArgs) {
  return currentUrl.pathname !== nextUrl.pathname || currentUrl.search === nextUrl.search;
}

export default function Tracked({ loaderData: { loadedAt, tracked } }: Route.ComponentProps) {
  const [parameters] = useSearchParams();
  return (
    <Page>
      <TrackedPage
        loaded={tracked}
        moments={useMoments(loadedAt)}
        view={readTrackedView(parameters)}
      />
    </Page>
  );
}
