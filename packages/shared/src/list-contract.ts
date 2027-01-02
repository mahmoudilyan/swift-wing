import { z } from 'zod';
import { companyQuerySchema, maximumCompaniesAdded } from './company-search.ts';
import { creditAmountSchema } from './credits.ts';
import { agreementDateOrders } from './agreement-date.ts';
import { leadFieldSchema } from './lead-fields.ts';
import { leadRulesSchema, peopleRulesSchema } from './list-rules.ts';
import { nameSchema } from './sheet-contract.ts';
import { defaultStoreSeconds } from './store-pace.ts';
import { maximumToolCompanies } from './tool-search.ts';

export const maximumListLeads = 50_000;
export const maximumPeopleAdded = 10_000;
export const personPriceMicros = 1000;
export const listPageSize = 100;
export const shownRejections = 100;
export const leftOutColumn = 'Why it was left out';

export const listSources = ['csv', 'people_search', 'leads', 'technology'] as const;
export const listSourceSchema = z.enum(listSources);
export type ListSource = z.output<typeof listSourceSchema>;

export const listSourceFilters = [...listSources, 'live'] as const;
export const listRunFilters = ['running', 'paused', 'ended', 'finished', 'not_run'] as const;
export const listSortKeys = [
  'name',
  'source',
  'leads',
  'emails',
  'run',
  'changed',
  'credits',
] as const;

const count = z.number().int().min(0);
const givenId = z.uuid().toLowerCase();

function readChoices<const Choices extends readonly [string, ...string[]]>(choices: Choices) {
  const known = z.enum(choices);
  return z
    .string()
    .catch('')
    .transform((text) =>
      text.split(',').flatMap((choice) => {
        const result = known.safeParse(choice);
        return result.success ? [result.data] : [];
      }),
    );
}

export const listQuerySchema = z.object({
  q: z.string().trim().max(200).catch(''),
  source: readChoices(listSourceFilters),
  run: readChoices(listRunFilters),
  sort: z.enum(listSortKeys).optional().catch(undefined),
  direction: z.enum(['asc', 'desc']).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1_000_000).catch(1),
});
export type ListQuery = z.output<typeof listQuerySchema>;

const progress = { done: count, total: count };
export const listActivitySchema = z.discriminatedUnion('state', [
  z.object({ state: z.enum(['adding', 'running', 'paused', 'ended', 'stopped']), ...progress }),
  z.object({ state: z.enum(['finished', 'not_run', 'none']) }),
]);
export type ListActivity = z.output<typeof listActivitySchema>;

export const listPageSchema = z.object({
  totalCount: count,
  matchCount: count,
  creditsUsedMicros: count,
  lists: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      source: listSourceSchema,
      isLive: z.boolean(),
      leadCount: count,
      emailCount: count.nullable(),
      activity: listActivitySchema,
      changedAt: z.iso.datetime(),
      spentMicros: count,
    }),
  ),
});
export type ListPage = z.output<typeof listPageSchema>;

export const listBuildSchema = z.object({
  status: z.enum(['running', 'finished', 'failed', 'cancelled']),
  addedCount: count,
  requestedCount: count,
  finishedAt: z.iso.datetime().nullable().default(null),
  companies: z
    .object({
      checkedCount: count,
      goneCount: count,
      outsideCount: count,
      knownCount: count,
      unfitCount: count,
      unconfirmedCount: count,
      changedCount: count.default(0),
      uncheckedCount: count.default(0),
      endedEarly: z.boolean().default(false),
      waiting: z
        .object({ platform: z.string().nullable(), until: z.iso.datetime() })
        .nullable()
        .default(null),
    })
    .nullable()
    .default(null),
});
export type ListBuild = z.output<typeof listBuildSchema>;

export const columnTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('field'), field: leadFieldSchema }),
  z.object({ kind: z.literal('name_part'), part: z.enum(['first', 'last']) }),
  z.object({ kind: z.literal('column'), columnId: givenId }),
  z.object({ kind: z.literal('new'), name: nameSchema }),
]);
export type ColumnTarget = z.output<typeof columnTargetSchema>;

export const importCheckSchema = z.object({
  rowCount: count,
  columns: z.array(
    z.object({
      index: count,
      header: z.string(),
      example: z.string(),
      target: columnTargetSchema.nullable(),
      holdsAnswers: z.boolean(),
      holdsDates: z.boolean(),
      noCount: count,
      refusalCount: count.nullable(),
      unclearDate: z.string().nullable(),
    }),
  ),
});
export type ImportCheck = z.output<typeof importCheckSchema>;

export const importColumnSchema = z.object({ index: count, target: columnTargetSchema });
export type ImportColumn = z.output<typeof importColumnSchema>;

export const agreementPurposes = ['ads', 'emails'] as const;
export const longestAgreementAnswer = 300;
export const agreementPartSchema = z.object({
  purpose: z.enum(agreementPurposes),
  order: z.enum(agreementDateOrders).nullable(),
  how: z.string().trim().min(1).max(longestAgreementAnswer).nullable(),
  ignored: z
    .array(count)
    .refine((indexes) => new Set(indexes).size === indexes.length)
    .default([]),
});
export type AgreementPart = z.output<typeof agreementPartSchema>;

export const importResultSchema = z.object({
  listId: z.uuid(),
  listName: z.string(),
  fileName: z.string(),
  importedCount: count,
  rejectedCount: count,
  datedCount: count,
  unreadDateCount: count,
  unansweredCount: count,
  refusedCount: count,
  keptDateCount: count,
  takenDateCount: count,
  updatedCount: count,
  canDownload: z.boolean(),
  rejections: z.array(z.object({ lineNumber: count, summary: z.string(), reason: z.string() })),
});
export type ImportResult = z.output<typeof importResultSchema>;

export const leftOutRowsSchema = z.object({
  fileName: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});
export type LeftOutRows = z.output<typeof leftOutRowsSchema>;

export const foundPersonSchema = z.object({
  name: z.string(),
  jobTitle: z.string(),
  company: z.string(),
  linkedinUrl: z.string(),
  industry: z.string(),
  companySize: z.string(),
});
export type FoundPerson = z.output<typeof foundPersonSchema>;

export const searchAdviceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['rule', 'group']), id: z.string(), countWithout: z.number() }),
  z.object({ kind: z.enum(['none', 'only_rule']) }),
]);
export type SearchAdvice = z.output<typeof searchAdviceSchema>;

const preview = {
  matchCount: count,
  isExact: z.boolean(),
  people: z.array(foundPersonSchema.pick({ name: true, jobTitle: true, company: true })),
  advice: searchAdviceSchema.nullable(),
};
export const searchPreviewSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('counting'), id: z.uuid() }),
  z.object({ status: z.literal('failed'), id: z.uuid() }),
  z.object({
    status: z.literal('done'),
    id: z.uuid(),
    ...preview,
    companyCount: count.nullable(),
  }),
]);
export type SearchPreview = z.output<typeof searchPreviewSchema>;

export const leadPreviewSchema = z.object({ totalCount: count, ...preview });
export type LeadPreview = z.output<typeof leadPreviewSchema>;

const leaveOut = { leaveOutKnown: z.boolean(), leaveOutDoNotContact: z.boolean() };
export const peopleSearchRequestSchema = z.object({ rules: peopleRulesSchema, ...leaveOut });
export const leadPreviewRequestSchema = z.object({ rules: leadRulesSchema });

const addedPeople = {
  requestId: givenId,
  rules: peopleRulesSchema,
  ...leaveOut,
  peopleCount: z.number().int().min(1).max(maximumPeopleAdded),
  companyLimit: z.number().int().min(1).max(maximumToolCompanies).nullable().default(null),
};
export const addPeopleSchema = z.object(addedPeople);
export type AddPeople = z.output<typeof addPeopleSchema>;

const addedCompanies = {
  requestId: givenId,
  query: companyQuerySchema,
  ...leaveOut,
  companyCount: z.number().int().min(1).max(maximumCompaniesAdded),
};
export const addCompaniesSchema = z.object(addedCompanies);
export type AddCompanies = z.output<typeof addCompaniesSchema>;

export const createListSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('people_search'), name: nameSchema, ...addedPeople }),
  z.object({ source: z.literal('technology'), name: nameSchema, ...addedCompanies }),
  z.object({
    source: z.literal('leads'),
    requestId: givenId,
    name: nameSchema,
    rules: leadRulesSchema,
    isLive: z.boolean(),
  }),
]);
export type CreateList = z.output<typeof createListSchema>;

export const createEmptyListSchema = z.object({
  source: z.undefined().optional(),
  requestId: givenId.optional(),
  name: nameSchema,
});

export const createdSchema = z.object({ id: z.uuid() });

const listName = z.object({ id: z.uuid(), name: z.string() });
export const listBuilderSchema = z.object({
  peopleCount: count,
  companyCount: count.default(0),
  listCount: count,
  doNotContactCount: count,
  lists: z.array(listName),
  industries: z.array(z.string()),
  creditsLeft: creditAmountSchema.nullable(),
  storeSeconds: z.number().positive().default(defaultStoreSeconds),
  into: listName.nullable(),
});
export type ListBuilder = z.output<typeof listBuilderSchema>;

export const listUsesSchema = z.object({
  audiences: z.array(z.string()),
  workflows: z.array(z.string()),
  signals: z.array(z.string()),
  signalsLeavingOut: z.array(z.string()),
});
export type ListUses = z.output<typeof listUsesSchema>;

export const doNotContactRequestSchema = z.object({
  listId: givenId,
  leadIds: z.array(givenId).min(1).max(1000),
});
export const doNotContactAnswerSchema = z.object({ leadCount: count });
