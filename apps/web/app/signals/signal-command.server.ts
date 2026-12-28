import type { z } from 'zod';
import type { signalCommandSchema } from './signal-commands.ts';

type Command = z.output<typeof signalCommandSchema>;
type ApiCommand = { method: 'DELETE' | 'PATCH' | 'POST'; path: string; body?: object };

export function describeSignalCommand(command: Command): ApiCommand {
  switch (command.intent) {
    case 'create':
      return { method: 'POST', path: '/signals', body: command.signal };
    case 'save':
      return { method: 'PATCH', path: `/signals/${command.signalId}`, body: command.signal };
    case 'switch':
      return {
        method: 'POST',
        path: `/signals/${command.signalId}/switch`,
        body: { enabled: command.enabled },
      };
    case 'delete':
      return { method: 'DELETE', path: `/signals/${command.signalId}` };
    case 'mark-seen':
      return { method: 'POST', path: '/signals/seen' };
    case 'mark-wrong':
      return { method: 'POST', path: `/signals/hits/${command.hitId}/wrong` };
    case 'read-forms':
      return { method: 'PATCH', path: `/sites/${command.siteId}`, body: { readsForms: true } };
    case 'preview':
      return { method: 'POST', path: '/signals/preview', body: command.signal };
  }
}
