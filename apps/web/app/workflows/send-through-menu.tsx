import { handWorkflowsSchema, maximumHandStarts } from '@swift-wing/shared';
import { Button, Menu } from '@swift-wing/ui';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { formatCount, formatNumber } from '../format-count.ts';
import { useList } from '../leads/list-context.tsx';
import { writeSelection } from '../leads/selection.ts';
import { useRemote } from './panels/use-remote.ts';
import { sendWorkflowCommand } from './send-workflow-command.ts';

type HandWorkflow = { id: string; name: string };
type Started = { started: number; skipped: number };
type StartRequest = { text: string; requestId: string };

function describeStarted({ skipped, started }: Started, name: string) {
  const reason = `${formatCount(skipped, 'lead')} ${skipped === 1 ? 'was' : 'were'} left out, already on ${skipped === 1 ? 'its' : 'their'} way or deleted.`;
  return {
    tone: started === 0 ? 'failed' : 'plain',
    title:
      started === 0 ? 'No lead was sent' : `${formatCount(started, 'lead')} sent through ${name}`,
    ...(skipped === 0 ? {} : { text: reason }),
  } as const;
}

function useStart() {
  const { listId, say, selection } = useList();
  const [isSending, setIsSending] = useState(false);
  const last = useRef<StartRequest>(null);

  async function start({ id, name }: HandWorkflow) {
    const chosen = writeSelection(selection);
    if (chosen.kind !== 'rows') {
      return;
    }
    const text = JSON.stringify([id, chosen.rowIds]);
    if (last.current?.text !== text) {
      last.current = { text, requestId: crypto.randomUUID() };
    }
    setIsSending(true);
    const { error, value } = await sendWorkflowCommand({
      intent: 'start',
      workflowId: id,
      requestId: last.current.requestId,
      sheetId: listId,
      rowIds: chosen.rowIds,
    });
    setIsSending(false);
    if (value === undefined) {
      say({ tone: 'failed', title: 'The leads were not sent', text: error });
      return;
    }
    last.current = null;
    say(describeStarted(value, name));
  }

  return { isSending, start };
}

type HandWorkflowItemsProps = { listId: string; onStart: (workflow: HandWorkflow) => void };

function HandWorkflowItems({ listId, onStart }: HandWorkflowItemsProps) {
  const { hasFailed, value } = useRemote(
    `/workflows/options/by-hand?sheetId=${listId}`,
    handWorkflowsSchema,
  );
  if (hasFailed) {
    return <Menu.Label role="status">The workflows didn&apos;t load. Open this again.</Menu.Label>;
  }
  if (value === undefined) {
    return <Menu.Label role="status">Loading workflows</Menu.Label>;
  }
  return value.length === 0 ? (
    <>
      <Menu.Label>No workflow for this list is started by hand and turned on.</Menu.Label>
      <Menu.Item component={Link} to="/workflows">
        Open workflows
      </Menu.Item>
    </>
  ) : (
    value.map((workflow) => (
      <Menu.Item
        key={workflow.id}
        onClick={() => {
          onStart(workflow);
        }}
      >
        {workflow.name}
      </Menu.Item>
    ))
  );
}

export function SendThroughMenu() {
  const { listId, selectedCount, selection } = useList();
  const { isSending, start } = useStart();
  const isTooMany = selection.kind === 'view' || selectedCount > maximumHandStarts;
  return (
    <Menu width={280} position="bottom-start">
      <Menu.Target>
        <Button
          variant="quiet"
          hasMenu
          isBusy={isSending}
          disabled={isTooMany}
          title={
            isTooMany
              ? `Select up to ${formatNumber(maximumHandStarts)} leads one by one`
              : undefined
          }
        >
          Send through a workflow
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <HandWorkflowItems listId={listId} onStart={(workflow) => void start(workflow)} />
      </Menu.Dropdown>
    </Menu>
  );
}
