import { signalHitDetailSchema } from '@swift-wing/shared';
import { useLocation, useNavigate, useOutletContext, useRevalidator } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import type { Moments } from '../../describe-time.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import { HitPanel } from '../../signals/hit-panel.tsx';
import { feedAddress } from '../../signals/signals-bar.tsx';
import classes from '../../signals/signals.module.css';
import { useLive } from '../../use-live.ts';
import type { Route } from './+types/hit';

const movingPause = 5000;
const quietPause = 60_000;

export const handle: PageHandle = { hidesPhoneTabs: true, isOverlay: true };

export async function loader(args: Route.LoaderArgs) {
  const path = `/signals/hits/${encodeURIComponent(args.params.hitId)}`;
  return { detail: await loadFromApi(args, { path, schema: signalHitDetailSchema }) };
}

export default function OpenHit({ loaderData }: Route.ComponentProps) {
  const { detail } = loaderData;
  const moments = useOutletContext<Moments>();
  const navigate = useNavigate();
  const { search } = useLocation();
  const { revalidate } = useRevalidator();
  const { value } = useLive({
    loaded: detail,
    address: `${feedAddress}/hits/${detail.hit.id}/live`,
    schema: signalHitDetailSchema,
    readPause: ({ hit }) => (hit.outcome.state === 'running' ? movingPause : quietPause),
  });
  return (
    <div className={classes['panel']}>
      <HitPanel
        key={detail.hit.id}
        detail={value}
        moments={moments}
        onChanged={revalidate}
        onClose={() =>
          void navigate({ pathname: feedAddress, search }, { preventScrollReset: true })
        }
      />
    </div>
  );
}
