import { sendCommand } from '../send-command.ts';
import type { Answer } from '../send-command.ts';
import { workflowAnswerSchemas } from './workflow-commands.ts';
import type { WorkflowAnswer, WorkflowCommand, WorkflowIntent } from './workflow-commands.ts';

export function sendWorkflowCommand<Intent extends WorkflowIntent>(
  command: Extract<WorkflowCommand, { intent: Intent }>,
): Promise<Answer<WorkflowAnswer<Intent>>> {
  const intent: Intent = command.intent;
  return sendCommand<WorkflowAnswer<Intent>>({
    address: '/workflows/commands',
    body: command,
    schema: workflowAnswerSchemas[intent],
  });
}
