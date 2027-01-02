import { z } from 'zod';
import { companyAnswerSchema, companyCountriesSchema } from './company-countries.ts';
import { creditAmountSchema, creditStepMicros, toMicros } from './credits.ts';
import { nameSchema } from './sheet-contract.ts';

export const largestRunLimit = 100_000;
export const largestLeadLimit = 1000;

const creditLimit = (largest: number) =>
  z.number().int().min(creditStepMicros).max(toMicros(largest)).multipleOf(creditStepMicros);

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
  runLimitMicros: creditLimit(largestRunLimit),
  leadLimitMicros: creditLimit(largestLeadLimit).nullable(),
});

export type WorkspaceSettings = z.output<typeof workspaceSettingsSchema>;

export const settingsSchema = z.object({
  name: z.string(),
  isAdmin: z.boolean(),
  runLimitMicros: z.number().int(),
  leadLimitMicros: z.number().int().nullable(),
  emails: emailChoicesSchema.extend({ isSetUp: z.boolean(), address: z.string().nullable() }),
  companyCountries: companyAnswerSchema.nullable(),
});

export type Settings = z.output<typeof settingsSchema>;

export const countriesChangeSchema = z.object({
  countries: companyCountriesSchema,
  previous: z.array(z.string()).nullable(),
});

export type CountriesChange = z.output<typeof countriesChangeSchema>;

export const settingsChangeSchema = z
  .object({
    workspace: workspaceSettingsSchema.optional(),
    emails: emailChoicesSchema.optional(),
    companyCountries: countriesChangeSchema.optional(),
  })
  .refine(
    ({ workspace, emails, companyCountries }) =>
      companyCountries === undefined || (workspace === undefined && emails === undefined),
    'The countries of the company are saved on their own.',
  );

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
  boughtLeft: creditAmountSchema,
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
