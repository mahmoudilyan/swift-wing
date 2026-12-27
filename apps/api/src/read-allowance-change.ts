import { parseArgs } from 'node:util';
import { z } from 'zod';

export const allowanceUsage = `Usage:
  set-allowance --workspace <id> --to <credits|unlimited>
  set-allowance --every-workspace-with <credits> --to <credits|unlimited>`;

const microsPerCredit = 1000;
const mostCredits = 1_000_000_000;
const credits = z
  .string()
  .regex(/^\d+$/, 'Write whole credits, without separators')
  .transform((text) => Number(text))
  .pipe(z.number().max(mostCredits))
  .transform((count) => count * microsPerCredit);

const optionsSchema = z
  .object({
    'every-workspace-with': credits.optional(),
    to: z.union([z.literal('unlimited').transform(() => null), credits]),
    workspace: z.uuid().optional(),
  })
  .transform((options, context) => {
    const { 'every-workspace-with': currentMicros, to: micros, workspace: workspaceId } = options;
    if (workspaceId !== undefined && currentMicros === undefined) {
      return { micros, workspaceId };
    }
    if (currentMicros !== undefined && workspaceId === undefined) {
      return { micros, currentMicros };
    }
    context.addIssue({
      code: 'custom',
      message: 'Choose either --workspace or --every-workspace-with',
    });
    return z.NEVER;
  });

export function readAllowanceChange(args: readonly string[]) {
  const { values } = parseArgs({
    args: args.filter((argument) => argument !== '--'),
    options: {
      'every-workspace-with': { type: 'string' },
      to: { type: 'string' },
      workspace: { type: 'string' },
    },
  });
  return optionsSchema.parse(values);
}
