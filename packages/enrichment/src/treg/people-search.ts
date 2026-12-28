import { readCompanySize, readLinkedinSlug } from '@swift-wing/shared';
import type { FoundPerson } from '@swift-wing/shared';
import { z } from 'zod';
import { cleanText } from './clean-text.ts';
import type { AnswerReading, CallReader } from './outcomes.ts';

export type PeoplePage = { people: FoundPerson[]; total: number; isLast: boolean };

export const peoplePageSize = 50;

const text = z.string().nullish();
const leadSchema = z.object({
  fullName: text,
  full_name: text,
  firstName: text,
  first_name: text,
  lastName: text,
  last_name: text,
  title: text,
  companyName: text,
  organization_name: text,
  linkedinUrl: text,
  linkedin_url: text,
  companySize: z.union([z.string(), z.number()]).nullish(),
  organization_size: z.union([z.string(), z.number()]).nullish(),
  industry: text,
  organization_industry: text,
});
const total = z.number().int().min(0);
const pageSchema = z.object({
  data: z.object({ leads: z.array(leadSchema), total: total.nullish() }),
  pagination: z.object({ total: total.nullish(), totalPages: total.nullish() }).nullish(),
});
const countSchema = z.object({ count: total });

function pickText(...values: (string | null | undefined)[]) {
  return values.map(cleanText).find((value) => value !== '') ?? '';
}

function readPerson(lead: z.output<typeof leadSchema>): FoundPerson | null {
  const firstName = pickText(lead.firstName, lead.first_name);
  const lastName = pickText(lead.lastName, lead.last_name);
  const name = pickText(lead.fullName, lead.full_name, `${firstName} ${lastName}`);
  const linkedinUrl = pickText(lead.linkedinUrl, lead.linkedin_url);
  const companySize = String(lead.companySize ?? lead.organization_size ?? '');
  return name === ''
    ? null
    : {
        name,
        jobTitle: pickText(lead.title),
        company: pickText(lead.companyName, lead.organization_name),
        linkedinUrl: readLinkedinSlug(linkedinUrl) === undefined ? '' : linkedinUrl,
        industry: pickText(lead.industry, lead.organization_industry),
        companySize: readCompanySize(companySize) === undefined ? '' : companySize.trim(),
      };
}

function readPage(body: unknown, page: number): AnswerReading<PeoplePage> {
  const result = pageSchema.safeParse(body);
  const { data, pagination } = result.data ?? {};
  const count = data?.total ?? pagination?.total;
  if (data === undefined || count === undefined || count === null) {
    return { kind: 'unreadable' };
  }
  const totalPages = pagination?.totalPages ?? Math.ceil(count / peoplePageSize);
  return {
    kind: 'found',
    value: {
      people: data.leads.map(readPerson).filter((person) => person !== null),
      total: count,
      isLast: page >= totalPages,
    },
  };
}

const freeCall = { isFree: true, missStatuses: [], throttleStatuses: [] } as const;

export function createPageReader(page: number): CallReader<PeoplePage> {
  return { ...freeCall, read: (body) => readPage(body, page) };
}

export const countReader: CallReader<number> = {
  ...freeCall,
  read: (body) => {
    const result = countSchema.safeParse(body);
    return result.success ? { kind: 'found', value: result.data.count } : { kind: 'unreadable' };
  },
};
