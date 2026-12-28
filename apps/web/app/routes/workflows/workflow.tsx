import { workflowDetailSchema, workflowOptionsSchema } from '@swift-wing/shared';
import { useLocation } from 'react-router';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { z } from 'zod';
import { loadFromApi } from '../../call-api.server.ts';
import { useLive } from '../../use-live.ts';
import { BuilderPage } from '../../workflows/builder/builder-page.tsx';
import { findStepPanel } from '../../workflows/builder/panel.ts';
import { isMoving } from '../../workflows/describe-last-run.ts';
import type { Route } from './+types/workflow';

const movingPause = 5000;
const quietPause = 60_000;
const arrivalSchema = z.object({ message: z.string() });

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData.workflow.name} | Swiftwing` }];
}

export function shouldRevalidate({ currentUrl, nextUrl }: ShouldRevalidateFunctionArgs) {
  return currentUrl.pathname !== nextUrl.pathname;
}

export async function loader(args: Route.LoaderArgs) {
  const path = `/workflows/${encodeURIComponent(args.params.workflowId)}`;
  const [workflow, options] = await Promise.all([
    loadFromApi(args, { path, schema: workflowDetailSchema }),
    loadFromApi(args, { path: '/workflow-options', schema: workflowOptionsSchema }),
  ]);
  const stepId = args.url.searchParams.get('step');
  return { workflow, options, stepId, loadedAt: new Date().toISOString() };
}

export default function Workflow({ loaderData }: Route.ComponentProps) {
  const { loadedAt, options, stepId, workflow: loaded } = loaderData;
  const location = useLocation();
  const arrival = arrivalSchema.safeParse(location.state);
  const { refresh, value: workflow } = useLive({
    loaded,
    address: `/workflows/${loaded.id}/live`,
    schema: workflowDetailSchema,
    readPause: ({ state }) => (isMoving(state) ? movingPause : quietPause),
  });
  return (
    <BuilderPage
      key={loaded.id}
      workflow={workflow}
      live={workflow}
      startName={workflow.name}
      {...(arrival.success ? { startMessage: arrival.data.message } : {})}
      startPanel={findStepPanel(stepId, loaded)}
      options={options}
      loadedAt={loadedAt}
      refresh={refresh}
    />
  );
}
