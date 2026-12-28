import { createStarter, workflowOptionsSchema, workflowStarterSlugs } from '@swift-wing/shared';
import type { WorkflowDefinition } from '@swift-wing/shared';
import { useMemo } from 'react';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { useClock } from '../../use-clock.ts';
import screenClasses from '../../workflows/builder/bigger-screen.module.css';
import { BiggerScreen } from '../../workflows/builder/bigger-screen.tsx';
import { BuilderPage } from '../../workflows/builder/builder-page.tsx';
import type { Route } from './+types/new';

const timeZone = 'UTC';
const empty: WorkflowDefinition = { schema: 1, timeZone, start: null, steps: [] };

export function meta() {
  return [{ title: 'New workflow | Swiftwing' }];
}

export function shouldRevalidate({ currentUrl, nextUrl }: ShouldRevalidateFunctionArgs) {
  return currentUrl.searchParams.get('from') !== nextUrl.searchParams.get('from');
}

export async function loader(args: Route.LoaderArgs) {
  const asked = args.url.searchParams.get('from');
  const slug = workflowStarterSlugs.find((known) => known === asked);
  const options = await loadFromApi(args, {
    path: '/workflow-options',
    schema: workflowOptionsSchema,
  });
  const starter =
    slug === undefined
      ? { name: 'New workflow', definition: empty }
      : createStarter(slug, {
          timeZone,
          makeId: () => crypto.randomUUID(),
          signals: options.signals,
        });
  return { ...starter, from: slug ?? null, options, loadedAt: new Date().toISOString() };
}

const version = 0;
const stay = () => Promise.resolve();

export default function NewWorkflow({ loaderData }: Route.ComponentProps) {
  const { definition, from, loadedAt, name, options } = loaderData;
  const { timeZone: shown } = useClock(loadedAt);
  const zone = shown ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const live = useMemo(
    () => ({ version, definition: { ...definition, timeZone: zone } }),
    [definition, zone],
  );
  return (
    <>
      <BiggerScreen />
      <div className={screenClasses['builder']}>
        <BuilderPage
          key={from}
          workflow={null}
          live={live}
          startName={name}
          startPanel={{ kind: from === null ? 'choose-start' : 'start' }}
          options={options}
          loadedAt={loadedAt}
          refresh={stay}
        />
      </div>
    </>
  );
}
