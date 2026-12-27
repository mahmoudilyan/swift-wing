import { StartRunPanel } from '../../leads/panels/start-run-panel.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/start-run';

export const handle: PageHandle = { isOverlay: true };

export default function StartRun({ params }: Route.ComponentProps) {
  return <StartRunPanel key={params.columnId} columnId={params.columnId} />;
}
