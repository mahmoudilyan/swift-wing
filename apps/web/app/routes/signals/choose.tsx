import { signalOptionsSchema } from '@swift-wing/shared';
import { Button, CrumbLink, Page, PageBar } from '@swift-wing/ui';
import { Link } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { ChoosePage } from '../../signals/choose-page.tsx';
import { feedAddress } from '../../signals/signals-bar.tsx';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/choose';

export function meta() {
  return [{ title: 'New signal | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { kinds, sites } = await loadFromApi(args, {
    path: '/signals/options',
    schema: signalOptionsSchema,
  });
  return { kinds, loadedAt: Date.now(), sites };
}

export default function ChooseSignal({ loaderData }: Route.ComponentProps) {
  const { kinds, loadedAt, sites } = loaderData;
  return (
    <Page>
      <PageBar
        title="New signal"
        parent={
          <CrumbLink component={Link} to={feedAddress}>
            Signals
          </CrumbLink>
        }
        actions={
          <Button variant="quiet" component={Link} to={feedAddress}>
            Cancel
          </Button>
        }
      />
      <ChoosePage kinds={kinds} sites={sites} moments={useMoments(loadedAt)} />
    </Page>
  );
}
