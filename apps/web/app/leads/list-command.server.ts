import type { z } from 'zod';
import { listAnswerSchemas } from './list-commands.ts';
import type { listCommandSchema } from './list-commands.ts';

type Command = z.output<typeof listCommandSchema>;
type ApiCommand = { method: 'DELETE' | 'PATCH' | 'POST'; path: string; body?: object };

function describeLeadCommand(
  list: string,
  command: Extract<Command, { leadId: string } | { intent: 'delete-leads' | 'do-not-contact' }>,
  listId: string,
): ApiCommand {
  switch (command.intent) {
    case 'edit-cell':
      return {
        method: 'PATCH',
        path: `${list}/rows/${command.leadId}/cells/${command.columnId}`,
        body: { value: command.value },
      };
    case 'retry-cell':
      return {
        method: 'POST',
        path: `${list}/rows/${command.leadId}/cells/${command.columnId}/retry`,
        body: { acceptRepeatCharge: command.acceptRepeatCharge },
      };
    case 'delete-leads':
      return {
        method: 'POST',
        path: `${list}/rows/delete`,
        body: { selection: command.selection },
      };
    case 'do-not-contact':
      return {
        method: 'POST',
        path: '/do-not-contact',
        body: { listId, leadIds: command.leadIds },
      };
  }
}

function describeListCommand(
  list: string,
  command: Exclude<Command, Parameters<typeof describeLeadCommand>[1]>,
): ApiCommand {
  switch (command.intent) {
    case 'rename-list':
      return { method: 'PATCH', path: list, body: { name: command.name } };
    case 'delete-list':
      return { method: 'DELETE', path: list };
    case 'rename-column':
      return {
        method: 'PATCH',
        path: `${list}/columns/${command.columnId}`,
        body: { name: command.name },
      };
    case 'delete-column':
      return { method: 'DELETE', path: `${list}/columns/${command.columnId}` };
    case 'add-column': {
      const { inputs, output } = command;
      return { method: 'POST', path: `${list}/enrichment-columns`, body: { inputs, output } };
    }
    case 'estimate': {
      const { columnId, include, selection } = command;
      const path = `${list}/columns/${columnId}/estimate`;
      return { method: 'POST', path, body: { include, selection } };
    }
    case 'start-run': {
      const { columnId, include, limitMicros, selection } = command;
      const path = `${list}/columns/${columnId}/runs`;
      return { method: 'POST', path, body: { include, limitMicros, selection } };
    }
  }
}

export function describeCommand(listId: string, command: Command) {
  const list = `/lists/${encodeURIComponent(listId)}`;
  const isAboutLeads =
    command.intent === 'edit-cell' ||
    command.intent === 'retry-cell' ||
    command.intent === 'delete-leads' ||
    command.intent === 'do-not-contact';
  return {
    ...(isAboutLeads
      ? describeLeadCommand(list, command, listId)
      : describeListCommand(list, command)),
    schema: listAnswerSchemas[command.intent],
  };
}
