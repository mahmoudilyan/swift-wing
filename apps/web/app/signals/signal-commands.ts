import {
  createdSignalSchema,
  createTrackedSignalSchema,
  signalPreviewSchema,
  previewSignalSchema,
  trackedSignalInputSchema,
} from '@swift-wing/shared';
import { z } from 'zod';
import { sendCommand } from '../send-command.ts';
import type { Answer } from '../send-command.ts';

const signalId = z.uuid();

export const signalCommandSchema = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('create'), signal: createTrackedSignalSchema }),
  z.object({ intent: z.literal('save'), signalId, signal: trackedSignalInputSchema }),
  z.object({ intent: z.literal('switch'), signalId, enabled: z.boolean() }),
  z.object({ intent: z.literal('delete'), signalId }),
  z.object({ intent: z.literal('mark-seen') }),
  z.object({ intent: z.literal('mark-wrong'), hitId: z.uuid() }),
  z.object({ intent: z.literal('read-forms'), siteId: z.uuid() }),
  z.object({ intent: z.literal('preview'), signal: previewSignalSchema }),
]);
export type SignalCommand = z.input<typeof signalCommandSchema>;
export type SignalIntent = SignalCommand['intent'];

const answerSchemas = {
  create: createdSignalSchema,
  save: z.unknown(),
  switch: z.unknown(),
  delete: z.unknown(),
  'mark-seen': z.unknown(),
  'mark-wrong': z.unknown(),
  'read-forms': z.unknown(),
  preview: signalPreviewSchema,
} as const satisfies Record<SignalIntent, z.ZodType>;

export type SignalAnswer<Intent extends SignalIntent> = z.output<(typeof answerSchemas)[Intent]>;

export const signalAnswerSchemas: {
  [Intent in SignalIntent]: z.ZodType<SignalAnswer<Intent>>;
} = answerSchemas;

export function sendSignalCommand<Intent extends SignalIntent>(
  command: Extract<SignalCommand, { intent: Intent }>,
  signal?: AbortSignal,
): Promise<Answer<SignalAnswer<Intent>>> {
  const intent: Intent = command.intent;
  return sendCommand<SignalAnswer<Intent>>({
    address: '/signals/commands',
    body: command,
    schema: signalAnswerSchemas[intent],
    ...(signal === undefined ? {} : { signal }),
  });
}
