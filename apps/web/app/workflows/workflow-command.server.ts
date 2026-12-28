import type { z } from 'zod';
import type { workflowCommandSchema } from './workflow-commands.ts';

type Command = z.output<typeof workflowCommandSchema>;
type ApiCommand = { method: 'DELETE' | 'PATCH' | 'POST' | 'PUT'; path: string; body?: object };

export function describeWorkflowCommand(command: Command): ApiCommand {
  switch (command.intent) {
    case 'create': {
      const { definition, name, requestId } = command;
      return { method: 'POST', path: '/workflows', body: { definition, name, requestId } };
    }
    case 'test': {
      const { definition, requestId, rowId, sheetId, workflowId } = command;
      const body = { definition, requestId, rowId, sheetId, workflowId };
      return { method: 'POST', path: '/workflow-tests', body };
    }
    case 'save': {
      const { baseVersion, definition, workflowId } = command;
      return {
        method: 'PUT',
        path: `/workflows/${workflowId}`,
        body: { baseVersion, definition },
      };
    }
    case 'switch':
      return {
        method: 'PATCH',
        path: `/workflows/${command.workflowId}`,
        body: { enabled: command.enabled },
      };
    case 'rename':
      return {
        method: 'PATCH',
        path: `/workflows/${command.workflowId}`,
        body: { name: command.name },
      };
    case 'delete':
      return { method: 'DELETE', path: `/workflows/${command.workflowId}` };
    case 'send-again':
      return {
        method: 'POST',
        path: `/workflows/${command.workflowId}/steps/${command.stepId}/send-again`,
        body: { version: command.version },
      };
    case 'start': {
      const { requestId, selection, sheetId, workflowId } = command;
      const body = { requestId, selection, sheetId };
      return { method: 'POST', path: `/workflows/${workflowId}/starts`, body };
    }
  }
}
