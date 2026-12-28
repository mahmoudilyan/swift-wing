import { sendCommand } from '../send-command.ts';
import { runAnswerSchema } from './run-commands.ts';
import type { RunCommand } from './run-commands.ts';

export function sendRunCommand(runId: string, command: RunCommand) {
  return sendCommand({
    address: `/runs/${runId}/commands`,
    body: command,
    schema: runAnswerSchema,
  });
}

export function sendToRuns(runIds: readonly string[], command: RunCommand) {
  return Promise.all(runIds.map((runId) => sendRunCommand(runId, command)));
}
