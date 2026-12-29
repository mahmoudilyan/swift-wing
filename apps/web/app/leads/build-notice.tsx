import type { ListHead } from '@swift-wing/shared';
import { Button, IconButton, Notice } from '@swift-wing/ui';
import { useState } from 'react';
import { describeBuildResult } from './describe-build-result.ts';
import { describeProgress } from './describe-build-progress.ts';
import { useList } from './list-context.tsx';
import classes from './list-states.module.css';
import { sendListCommand } from './store/list-api.ts';

function StopAdding() {
  const { listId, say, store } = useList();
  const [isBusy, setIsBusy] = useState(false);

  async function stop() {
    setIsBusy(true);
    const { error } = await sendListCommand(listId, { intent: 'stop-adding' });
    await store.refresh();
    setIsBusy(false);
    if (error !== undefined) {
      say({ title: error, tone: 'failed' });
    }
  }

  return (
    <Button isBusy={isBusy} onClick={() => void stop()}>
      Stop
    </Button>
  );
}

function ProgressNotice({ build }: { build: NonNullable<ListHead['build']> }) {
  const { moments } = useList();
  const progress = describeProgress(build, moments);
  return (
    progress !== null && (
      <div className={classes['result']}>
        <Notice title={progress.title} tone={progress.tone} action={<StopAdding />}>
          {progress.text}
        </Notice>
      </div>
    )
  );
}

export function BuildNotice() {
  const { build } = useList().state.head;
  const [openedAt] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (build?.status === 'running') {
    return <ProgressNotice build={build} />;
  }
  const result = describeBuildResult(build, openedAt);
  if (result === null || build?.finishedAt === dismissed) {
    return null;
  }
  const { text, title, tone } = result;
  return (
    <div role="status" className={classes['result']}>
      <Notice
        title={title}
        tone={tone}
        action={
          <IconButton
            icon="cross"
            label="Dismiss"
            onClick={() => {
              setDismissed(build?.finishedAt ?? null);
            }}
          />
        }
      >
        {text}
      </Notice>
    </div>
  );
}
