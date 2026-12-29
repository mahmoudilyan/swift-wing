import { z } from 'zod';
import { nameSchema } from './sheet-contract.ts';

export const largestRunLimit = 1_000_000;
export const largestLeadLimit = 10_000;

const wholeCredits = (largest: number) =>
  z
    .number()
    .int()
    .min(1000)
    .max(largest * 1000)
    .multipleOf(1000);

export const emailChoicesSchema = z.object({
  runFinished: z.boolean(),
  runPaused: z.boolean(),
  failure: z.boolean(),
  lowCredits: z.boolean(),
  firstVisit: z.boolean(),
});

export type EmailChoices = z.output<typeof emailChoicesSchema>;

export const workspaceSettingsSchema = z.object({
  name: nameSchema,
  runLimitMicros: wholeCredits(largestRunLimit),
  leadLimitMicros: wholeCredits(largestLeadLimit).nullable(),
});

export type WorkspaceSettings = z.output<typeof workspaceSettingsSchema>;

export const settingsSchema = z.object({
  name: z.string(),
  isAdmin: z.boolean(),
  runLimitMicros: z.number().int(),
  leadLimitMicros: z.number().int().nullable(),
  emails: emailChoicesSchema.extend({ isSetUp: z.boolean(), address: z.string().nullable() }),
});

export type Settings = z.output<typeof settingsSchema>;

export const settingsChangeSchema = z.object({
  workspace: workspaceSettingsSchema.optional(),
  emails: emailChoicesSchema.optional(),
});

export type SettingsChange = z.output<typeof settingsChangeSchema>;

const count = z.number().int().min(0);

export const deletionPreviewSchema = z.object({
  name: z.string(),
  listCount: count,
  workflowCount: count,
  audienceCount: count,
  restorableUntil: z.iso.date(),
  planName: z.string().nullable(),
  planEndsOn: z.iso.date().nullable(),
  boughtLeft: count,
});

export type DeletionPreview = z.output<typeof deletionPreviewSchema>;

export const deletionSchema = z.object({
  name: z.string(),
  deletedAt: z.iso.datetime(),
  purgesOn: z.iso.date(),
  isAdmin: z.boolean(),
});

export type Deletion = z.output<typeof deletionSchema>;

export const deleteWorkspaceSchema = z.object({ name: z.string() });

export function isSameName(typed: string, name: string) {
  return typed.trim().normalize('NFC') === name.trim().normalize('NFC');
}
