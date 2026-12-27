import { describeRunBar, runRecordSchema, toMicros } from '@swift-wing/shared';
import type { RunBarDescription, RunRecord } from '@swift-wing/shared';
import {
  Button,
  FactList,
  FactRow,
  IconButton,
  Notice,
  PageBar,
  PanelSection,
  SidePanel,
} from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Moment } from '../components/moment.tsx';
import { useWorkspaceSummary } from '../shell/workspace-summary.tsx';
import { useLive } from '../use-live.ts';
import { isRunActive, listRunCredits, listRunResults, nameRunLeads } from './describe-run.ts';
import { RunActionButton } from './run-action-button.tsx';
import { RunDialogs } from './run-dialogs.tsx';
import classes from './run-panel.module.css';
import { useRunControls } from './use-run-controls.ts';
import type { RunControls } from './use-run-controls.ts';

const activePause = 2000;
const quietPause = 30_000;

type OpenRun = {
  run: RunRecord;
  description: RunBarDescription | null;
  controls: RunControls;
  problem: string | null;
};

function RunNote({ run }: { run: RunRecord }) {
  return (
    <>
      {`${run.sheetName}. `}
      <Moment at={run.createdAt} />
    </>
  );
}

function RunFacts({ description, problem, run }: Omit<OpenRun, 'controls'>) {
  return (
    <>
      {problem !== null && (
        <PanelSection>
          <Notice tone="failed" isAnnounced title={problem} />
        </PanelSection>
      )}
      {run.status === 'paused' && description !== null && (
        <PanelSection>
          <p className={classes['state']}>{description.title}</p>
        </PanelSection>
      )}
      <PanelSection title={`Results for ${nameRunLeads(run)}`}>
        <FactList>
          {listRunResults(run).map(({ name, value }) => (
            <FactRow key={name} name={name}>
              {value}
            </FactRow>
          ))}
        </FactList>
      </PanelSection>
      <PanelSection title="Credits">
        <FactList>
          {listRunCredits(run).map(({ isTotal, name, value }) => (
            <FactRow key={name} name={name} isTotal={isTotal}>
              {value}
            </FactRow>
          ))}
        </FactList>
      </PanelSection>
    </>
  );
}

function RunButtons({ controls, description, run }: Omit<OpenRun, 'problem'>) {
  return (
    <div className={classes['buttons']}>
      {description?.actions.map((action) => (
        <RunActionButton
          key={action.kind}
          action={action}
          controls={controls}
          listId={run.sheetId}
          runs={[run]}
        />
      ))}
      <Button component={Link} to={`/lists/${run.sheetId}`}>
        Open list
      </Button>
    </div>
  );
}

function PhoneRun({ onClose, ...open }: OpenRun & { onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const { run } = open;

  useEffect(() => {
    root.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, []);

  return (
    <div ref={root} className={classes['phone']}>
      <PageBar
        title={run.columnName}
        phoneParent={
          <IconButton
            icon="arrow-left"
            size="phone"
            label="Back to run history"
            onClick={onClose}
          />
        }
      />
      <p className={classes['note']}>
        <RunNote run={run} />
      </p>
      <RunFacts {...open} />
      <div className={classes['phoneButtons']}>
        <RunButtons {...open} />
      </div>
    </div>
  );
}

type RunPanelProps = {
  loaded: RunRecord;
  onClose: () => void;
  onChanged: () => Promise<void>;
};

export function RunPanel({ loaded, onChanged, onClose }: RunPanelProps) {
  const { refresh, value: run } = useLive({
    loaded,
    address: `/runs/${loaded.id}/live`,
    schema: runRecordSchema,
    readPause: (current) => (isRunActive(current) ? activePause : quietPause),
  });
  const { canBuyCredits, credits } = useWorkspaceSummary();
  const [problem, setProblem] = useState<string | null>(null);
  const controls = useRunControls({
    onProblem: setProblem,
    onChanged: async () => {
      setProblem(null);
      await Promise.all([refresh(), onChanged()]);
    },
  });
  const usage = {
    spentMicros: toMicros(credits.used),
    allowanceMicros: credits.total === null ? null : toMicros(credits.total),
  };
  const description = describeRunBar({
    runs: [run],
    doneCount: run.doneCount,
    usage,
    canBuyCredits,
  });
  const open = { controls, description, problem, run };
  return (
    <>
      <div className={classes['wide']}>
        <SidePanel
          title={run.columnName}
          note={<RunNote run={run} />}
          onClose={onClose}
          footer={<RunButtons {...open} />}
        >
          <RunFacts {...open} />
        </SidePanel>
      </div>
      <PhoneRun {...open} onClose={onClose} />
      <RunDialogs controls={controls} usage={usage} />
    </>
  );
}
