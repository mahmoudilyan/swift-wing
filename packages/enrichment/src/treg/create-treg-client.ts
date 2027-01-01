import { isCompanyFact, readDomain, readEmail } from '@swift-wing/shared';
import type { FoundTool, FundingEvent, NewsArticle } from '@swift-wing/shared';
import { readCompanyPagePrice } from '../company-query.ts';
import type { CompanyPage } from '../company-query.ts';
import type { CompanyFilters } from '../company-query.ts';
import { newsPriceMicros, roundsPriceMicros } from '../funding-query.ts';
import type { NewsQuery } from '../funding-query.ts';
import { readJobPagePrice, webPagePriceMicros } from '../job-query.ts';
import type { JobPostPage, JobPostQuery } from '../job-query.ts';
import type { PeopleFilters } from '../people-query.ts';
import { readListPriceMicros } from '../provider-catalog.ts';
import type { EnrichmentOutput, LookupEndpointId } from '../provider-catalog.ts';
import { readToolPagePrice } from '../tool-query.ts';
import type { ToolCompanyPage, ToolCompanyQuery } from '../tool-query.ts';
import type { EnrichmentInputs } from '../usable-inputs.ts';
import { lookupAdapters } from './adapters/index.ts';
import { describeRequest } from './adapters/lookup-adapter.ts';
import { callEndpoint } from './call-endpoint.ts';
import { companySearchId, createCompanyReader, describeCompanyTask } from './company-search.ts';
import { createEventsReader, describeEventsQuery, fundingEventsId } from './funding-events.ts';
import { describeNewsSearch, newsReader, newsSearchId } from './funding-news.ts';
import {
  describeJobCount,
  describeJobSearch,
  jobCountId,
  jobCountReader,
  jobPageReader,
  jobSearchId,
} from './job-posts.ts';
import { noCharge, noTrace } from './outcomes.ts';
import type {
  AnswerReading,
  CallReader,
  CompanyFacts,
  FinalReason,
  FoundValue,
  TregOutcome,
  TregSettings,
  Verification,
} from './outcomes.ts';
import { countReader, createPageReader, peoplePageSize } from './people-search.ts';
import type { PeoplePage } from './people-search.ts';
import { createRateGate } from './rate-gate.ts';
import { recoverAnswer } from './recover-answer.ts';
import { sendRequest } from './send-request.ts';
import type { TregRequest } from './send-request.ts';
import {
  createToolCompanyReader,
  describeToolCompanies,
  shownTools,
  toolCompaniesId,
  toolNamesId,
  toolNamesReader,
} from './tool-companies.ts';
import { readCatalogPrice, readSpendReport, signalChecksTag } from './usage-report.ts';
import type { PriceReading, SpendReport } from './usage-report.ts';
import { emailCheckReader, mainEmailCheck, spareEmailCheck } from './verify-email.ts';
import { pageReaderId, webPageReader } from './web-page.ts';

export type LookUpRequest = {
  endpointId: LookupEndpointId;
  output: EnrichmentOutput;
  inputs: EnrichmentInputs;
  workspaceId: string;
  lookupId: string;
  maximumMicros: number;
};
export type VerifyEmailRequest = { workspaceId: string; lookupId: string; email: string };
export type SearchRequest = {
  workspaceId: string;
  filters: PeopleFilters;
  page: number;
  purpose: 'preview' | 'build';
  idempotencyKey?: string;
};
export type CompanySearchRequest = {
  workspaceId: string;
  filters: CompanyFilters;
  cursor: string | null;
  seenBefore: number;
  limit: number;
  purpose: 'preview' | 'build';
  idempotencyKey: string;
};
export type ToolCompanyRequest = {
  workspaceId: string;
  query: ToolCompanyQuery;
  limit: number;
  page: number;
  purpose: 'preview' | 'build';
  idempotencyKey: string;
};
export type JobPostRequest = JobPostQuery & { idempotencyKey: string };
export type WebPageRequest = { url: string; idempotencyKey: string };
export type NewsRequest = NewsQuery & { idempotencyKey: string };
export type FundingEventsRequest = { companyDomain: string; idempotencyKey: string };
export type CountRequest = { workspaceId: string; filters: PeopleFilters };
export type RecoverCallRequest = {
  tregCallId: string;
  endpointId: LookupEndpointId;
  output: EnrichmentOutput;
  inputs: EnrichmentInputs;
};

export type TregClient = {
  lookUp: (request: LookUpRequest) => Promise<TregOutcome<FoundValue>>;
  findCompanyDomain: (request: {
    workspaceId: string;
    company: string;
  }) => Promise<TregOutcome<FoundValue>>;
  verifyEmail: (request: VerifyEmailRequest) => Promise<TregOutcome<Verification>>;
  searchPeople: (request: SearchRequest) => Promise<TregOutcome<PeoplePage>>;
  countPeople: (request: CountRequest) => Promise<TregOutcome<number>>;
  searchCompanies: (request: CompanySearchRequest) => Promise<TregOutcome<CompanyPage>>;
  findTools: (request: { workspaceId: string; text: string }) => Promise<TregOutcome<FoundTool[]>>;
  searchToolCompanies: (request: ToolCompanyRequest) => Promise<TregOutcome<ToolCompanyPage>>;
  findJobPosts: (request: JobPostRequest) => Promise<TregOutcome<JobPostPage>>;
  countJobPosts: (companyDomain: string) => Promise<TregOutcome<number>>;
  readWebPage: (request: WebPageRequest) => Promise<TregOutcome<string>>;
  searchFundingNews: (request: NewsRequest) => Promise<TregOutcome<NewsArticle[]>>;
  findFundingEvents: (request: FundingEventsRequest) => Promise<TregOutcome<FundingEvent[]>>;
  recoverCall: (request: RecoverCallRequest) => Promise<TregOutcome<FoundValue>>;
  readSpendByWorkspace: (day: string) => Promise<SpendReport | null>;
  readPrice: (endpointId: string) => Promise<PriceReading>;
};

const lookupTimeoutMs = 90_000;
const searchTimeoutMs = 60_000;
const otherTimeoutMs = 20_000;
const domainFinderId = 'hunter.domain-finder';
const companyEndpointIds: ReadonlySet<string> = new Set([
  domainFinderId,
  'getleadsio.companies.enrich',
]);
const skippedChecks: ReadonlySet<FinalReason> = new Set(['source_unavailable', 'provider_failed']);

function readFacts(facts: CompanyFacts, output: EnrichmentOutput): AnswerReading<FoundValue> {
  const value = isCompanyFact(output) ? facts[output] : undefined;
  return value === undefined
    ? { kind: 'not_found', facts }
    : { kind: 'found', value: { value, verification: null, facts } };
}

function createLookupReader(
  { endpointId, inputs, output }: Pick<LookUpRequest, 'endpointId' | 'inputs' | 'output'>,
  isFree: boolean,
): CallReader<FoundValue> {
  const { missStatuses, readAnswer, throttleStatuses } = lookupAdapters[endpointId];
  return {
    isFree,
    missStatuses,
    throttleStatuses,
    read: (body) => {
      const answer = readAnswer(body, inputs);
      if (answer.kind === 'facts') {
        return readFacts(answer.facts, output);
      }
      return answer.kind === 'found'
        ? { kind: 'found', value: { value: answer.value, verification: answer.verification } }
        : answer;
    },
  };
}

function refuseEmptyFilters(filters: PeopleFilters) {
  const hasFilter = Object.values(filters).some((filter) => Object.keys(filter).length > 0);
  if (!hasFilter) {
    throw new Error('A people search needs at least one filter.');
  }
}

export function createTregClient(settings: TregSettings): TregClient {
  if (!/^[\x21-\x7e]+$/.test(settings.token)) {
    throw new Error('The treg token contains characters that are not allowed.');
  }
  const gate = createRateGate(settings.now);

  async function lookUp(
    request: Omit<LookUpRequest, 'lookupId'>,
    lookupId: string | undefined,
  ): Promise<TregOutcome<FoundValue>> {
    const { endpointId, inputs, maximumMicros, workspaceId } = request;
    const domain = companyEndpointIds.has(endpointId)
      ? readDomain(inputs.company ?? '')
      : undefined;
    if (domain !== undefined) {
      const value = { value: domain, verification: null };
      return { kind: 'found', value, charge: noCharge, trace: noTrace };
    }
    const described = describeRequest(lookupAdapters[endpointId], inputs);
    if (described === null) {
      return {
        kind: 'failed_final',
        reason: 'missing_input',
        charge: noCharge,
        trace: noTrace,
      };
    }
    return callEndpoint(settings, gate, {
      ...described,
      endpointId,
      workspaceId,
      idempotencyKey: lookupId,
      maximumMicros,
      timeoutMs: lookupTimeoutMs,
      isBackground: true,
      reader: createLookupReader(request, lookupId === undefined),
    });
  }

  function checkEmail(
    { email, lookupId, workspaceId }: VerifyEmailRequest,
    check: typeof mainEmailCheck,
  ) {
    return callEndpoint(settings, gate, {
      endpointId: check.endpointId,
      method: 'GET',
      parameters: { email, ...check.parameters },
      workspaceId,
      idempotencyKey: `${lookupId}${check.keySuffix}`,
      maximumMicros: check.priceMicros,
      timeoutMs: otherTimeoutMs,
      isBackground: true,
      reader: emailCheckReader,
    });
  }

  async function readRecord(
    request: Pick<TregRequest, 'path' | 'isPublic'> & {
      parameters: Record<string, string | number>;
    },
  ) {
    const answer = await sendRequest(settings, {
      ...request,
      method: 'GET',
      timeoutMs: otherTimeoutMs,
      workspaceId: null,
    });
    const isRead = answer.kind === 'answer' && answer.status >= 200 && answer.status < 300;
    return isRead && answer.body.kind === 'json' ? answer.body.value : undefined;
  }

  return {
    lookUp: ({ lookupId, ...request }) => lookUp(request, lookupId),
    findCompanyDomain: ({ workspaceId, company }) =>
      lookUp(
        {
          endpointId: domainFinderId,
          output: 'company_domain',
          inputs: { company },
          workspaceId,
          maximumMicros: 0,
        },
        undefined,
      ),
    verifyEmail: async (request) => {
      const email = readEmail(request.email);
      if (email === undefined) {
        return {
          kind: 'failed_final',
          reason: 'missing_input',
          charge: noCharge,
          trace: noTrace,
        };
      }
      const outcome = await checkEmail({ ...request, email }, mainEmailCheck);
      const needsSpare =
        outcome.kind === 'failed_final' &&
        outcome.charge.micros === 0 &&
        skippedChecks.has(outcome.reason);
      if (!needsSpare) {
        return outcome;
      }
      const spare = await checkEmail({ ...request, email }, spareEmailCheck);
      return spare.kind === 'unknown_charge' ? { ...spare, mayRepeat: false } : spare;
    },
    searchPeople: async ({ filters, idempotencyKey, page, purpose, workspaceId }) => {
      refuseEmptyFilters(filters);
      return callEndpoint(settings, gate, {
        endpointId: 'dropleads.people.search',
        method: 'POST',
        parameters: { filters, pagination: { page, limit: peoplePageSize } },
        workspaceId,
        idempotencyKey,
        maximumMicros: 0,
        timeoutMs: searchTimeoutMs,
        isBackground: purpose === 'build',
        reader: createPageReader(page),
      });
    },
    countPeople: async ({ filters, workspaceId }) => {
      refuseEmptyFilters(filters);
      return callEndpoint(settings, gate, {
        endpointId: 'dropleads.people.search.count',
        method: 'POST',
        parameters: { filters },
        workspaceId,
        maximumMicros: 0,
        timeoutMs: searchTimeoutMs,
        isBackground: false,
        reader: countReader,
      });
    },
    searchCompanies: async (request) => {
      const { filters, cursor, idempotencyKey, limit, purpose, seenBefore, workspaceId } = request;
      return callEndpoint(settings, gate, {
        endpointId: companySearchId,
        method: 'POST',
        parameters: [describeCompanyTask(filters, { limit, cursor })],
        workspaceId,
        idempotencyKey,
        maximumMicros: readCompanyPagePrice(limit),
        timeoutMs: searchTimeoutMs,
        isBackground: purpose === 'build',
        reader: createCompanyReader(seenBefore),
      });
    },
    findTools: async ({ text, workspaceId }) =>
      callEndpoint(settings, gate, {
        endpointId: toolNamesId,
        method: 'GET',
        parameters: { q: text, limit: shownTools, keyword_type: 'technology' },
        workspaceId,
        maximumMicros: 0,
        timeoutMs: otherTimeoutMs,
        isBackground: false,
        reader: toolNamesReader,
      }),
    searchToolCompanies: async ({ idempotencyKey, limit, page, purpose, query, workspaceId }) =>
      callEndpoint(settings, gate, {
        endpointId: toolCompaniesId,
        method: 'POST',
        parameters: describeToolCompanies(query, { limit, page }),
        workspaceId,
        idempotencyKey,
        maximumMicros: readToolPagePrice(limit),
        timeoutMs: searchTimeoutMs,
        isBackground: purpose === 'build',
        reader: createToolCompanyReader({ limit, page }),
      }),
    findJobPosts: async ({ idempotencyKey, ...query }) =>
      callEndpoint(settings, gate, {
        endpointId: jobSearchId,
        method: 'POST',
        parameters: describeJobSearch(query),
        workspaceId: signalChecksTag,
        idempotencyKey,
        maximumMicros: readJobPagePrice(query.limit),
        timeoutMs: searchTimeoutMs,
        isBackground: true,
        reader: jobPageReader,
      }),
    countJobPosts: async (companyDomain) =>
      callEndpoint(settings, gate, {
        endpointId: jobCountId,
        method: 'POST',
        parameters: describeJobCount(companyDomain),
        workspaceId: signalChecksTag,
        maximumMicros: 0,
        timeoutMs: otherTimeoutMs,
        isBackground: true,
        reader: jobCountReader,
      }),
    readWebPage: async ({ idempotencyKey, url }) =>
      callEndpoint(settings, gate, {
        endpointId: pageReaderId,
        method: 'POST',
        parameters: { url, formats: ['html'], onlyMainContent: false },
        workspaceId: signalChecksTag,
        idempotencyKey,
        maximumMicros: webPagePriceMicros,
        timeoutMs: searchTimeoutMs,
        isBackground: true,
        isFresh: true,
        reader: webPageReader,
      }),
    searchFundingNews: async ({ idempotencyKey, ...query }) =>
      callEndpoint(settings, gate, {
        endpointId: newsSearchId,
        method: 'POST',
        parameters: describeNewsSearch(query),
        workspaceId: signalChecksTag,
        idempotencyKey,
        maximumMicros: newsPriceMicros,
        timeoutMs: otherTimeoutMs,
        isBackground: true,
        isFresh: true,
        reader: newsReader,
      }),
    findFundingEvents: async ({ companyDomain, idempotencyKey }) =>
      callEndpoint(settings, gate, {
        endpointId: fundingEventsId,
        method: 'GET',
        parameters: describeEventsQuery(companyDomain),
        workspaceId: signalChecksTag,
        idempotencyKey,
        maximumMicros: roundsPriceMicros,
        timeoutMs: otherTimeoutMs,
        isBackground: true,
        isFresh: true,
        reader: createEventsReader(companyDomain),
      }),
    recoverCall: ({ tregCallId, ...lookup }) =>
      recoverAnswer(settings, {
        tregCallId,
        reader: createLookupReader(lookup, false),
        priceMicros: readListPriceMicros(lookup.endpointId),
        timeoutMs: lookupTimeoutMs,
      }),
    readSpendByWorkspace: async (day) => {
      const { organizationId } = settings;
      if (organizationId === null || organizationId === undefined) {
        return null;
      }
      const body = await readRecord({
        path: `/orgs/${encodeURIComponent(organizationId)}/usage/by-tag`,
        parameters: { key: 'workspace', days: 2 },
      });
      return readSpendReport(body, day);
    },
    readPrice: async (endpointId) => {
      const body = await readRecord({
        path: `/catalog/endpoints/${encodeURIComponent(endpointId)}`,
        parameters: {},
        isPublic: true,
      });
      return readCatalogPrice(body);
    },
  };
}
