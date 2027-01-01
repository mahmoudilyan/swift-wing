import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { companySearchId } from '../treg/company-search.ts';
import { jobSearchId } from '../treg/job-posts.ts';
import { toolCompaniesId } from '../treg/tool-companies.ts';
import { answer, refuse, refuseParameters } from './answers.ts';
import type { ProviderAnswer, ScriptedAnswer } from './answers.ts';
import {
  acceptsRequest,
  isFundingSourceId,
  isOwnerSourceId,
  isSampleEndpointId,
  isSignalSourceId,
  isStoreSourceId,
  isToolSourceId,
  placeSearchId,
  readSamplePrice,
} from './endpoints.ts';
import type {
  FundingSourceId,
  OwnerSourceId,
  Parameters,
  SampleEndpointId,
  SignalSourceId,
  StoreSourceId,
  ToolSourceId,
} from './endpoints.ts';
import { answerCompanySearch, readCompanySearchPrice } from './handle-company-search.ts';
import { answerFunding } from './handle-funding.ts';
import { answerJobs, readJobSearchPrice } from './handle-jobs.ts';
import { answerCompany, answerEmailCheck, answerPerson } from './handle-lookup.ts';
import { answerOwner } from './handle-owner-lookup.ts';
import { answerSearch } from './handle-search.ts';
import { answerStore } from './handle-store-lookup.ts';
import { answerTools, readToolSearchPrice } from './handle-tools.ts';
import { createIdempotencyStore } from './idempotency.ts';
import { readAskedDomain } from './sample-person.ts';
import { createSpecialDomains } from './special-domains.ts';
import type { SpecialBehaviour } from './special-domains.ts';

export type FakeTregCall = {
  endpointId: string;
  key: string | null;
  workspaceId: string | null;
  costMicros: number;
};
export type FakeTregOptions = {
  now?: () => Date;
  wait?: (ms: number) => Promise<void>;
  delayMs?: number;
  token?: string;
};
export type FakeTreg = {
  handle: (request: Request) => Promise<Response>;
  calls: readonly FakeTregCall[];
  script: (endpointId: string, answers: readonly ScriptedAnswer[]) => void;
  interrupt: (answer: ScriptedAnswer | null) => void;
};

type Call = {
  endpointId: SampleEndpointId;
  key: string | null;
  workspaceId: string;
  parameters: Parameters;
  fingerprint: string;
  request: Request;
};

const minuteMs = 60_000;
const searchesPerMinute = 60;
const maximumCalls = 100_000;
const parametersSchema = z.record(z.string(), z.unknown());
const taskSchema = z.tuple([parametersSchema]).transform(([task]) => task);

const waitFor = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function waitForever(request: Request) {
  return new Promise<never>((_, reject) => {
    const looking = setInterval(() => {
      if (request.signal.aborted) {
        clearInterval(looking);
        reject(new Error('The request was cancelled.'));
      }
    }, 10);
  });
}

function parseParameters(
  request: Request,
  endpointId: SampleEndpointId,
  body: string,
): Parameters | undefined {
  if (request.method === 'GET') {
    return Object.fromEntries(new URL(request.url).searchParams);
  }
  try {
    const isTask = endpointId === companySearchId || endpointId === placeSearchId;
    const schema = isTask ? taskSchema : parametersSchema;
    return schema.safeParse(JSON.parse(body)).data;
  } catch {
    return undefined;
  }
}

function answerNormally(
  { endpointId, parameters }: Call,
  isAlwaysMissed: boolean,
  now: Date,
): ProviderAnswer | null {
  if (isSignalSourceId(endpointId)) {
    return answerJobs(endpointId, parameters);
  }
  if (isFundingSourceId(endpointId)) {
    return answerFunding(endpointId, parameters, now);
  }
  if (isToolSourceId(endpointId)) {
    return answerTools(endpointId, parameters);
  }
  if (isOwnerSourceId(endpointId)) {
    return answerOwner(endpointId, parameters, isAlwaysMissed);
  }
  return isStoreSourceId(endpointId)
    ? answerStore(endpointId, parameters, isAlwaysMissed)
    : answerAboutPeople({ endpointId, parameters }, isAlwaysMissed, now);
}

function answerAboutPeople(
  {
    endpointId,
    parameters,
  }: {
    endpointId: Exclude<
      SampleEndpointId,
      FundingSourceId | OwnerSourceId | SignalSourceId | StoreSourceId | ToolSourceId
    >;
    parameters: Parameters;
  },
  isAlwaysMissed: boolean,
  now: Date,
): ProviderAnswer | null {
  switch (endpointId) {
    case companySearchId:
      return answerCompanySearch(parameters, now);
    case 'dropleads.people.search':
    case 'dropleads.people.search.count':
      return answerSearch(endpointId, parameters);
    case 'millionphones.people.email.verify':
    case 'millionverifier.people.email.verify':
      return answerEmailCheck(endpointId, parameters, isAlwaysMissed);
    case 'hunter.domain-finder':
    case 'getleadsio.companies.enrich':
      return answerCompany(endpointId, parameters);
    default:
      return answerPerson(endpointId, parameters, isAlwaysMissed);
  }
}

function readHighestPrice(endpointId: SampleEndpointId, parameters: Parameters) {
  if (endpointId === companySearchId) {
    return readCompanySearchPrice(parameters);
  }
  if (endpointId === toolCompaniesId) {
    return readToolSearchPrice(parameters);
  }
  return endpointId === jobSearchId ? readJobSearchPrice(parameters) : readSamplePrice(endpointId);
}

export function createFakeTreg({
  delayMs = 0,
  now = () => new Date(),
  token = 'sample',
  wait = waitFor,
}: FakeTregOptions = {}): FakeTreg {
  const calls: FakeTregCall[] = [];
  const scripts = new Map<string, ScriptedAnswer[]>();
  const spentMicros = new Map<string, number>();
  const store = createIdempotencyStore(now);
  const findSpecialBehaviour = createSpecialDomains();
  let searchTimes: number[] = [];
  let interruption: ScriptedAnswer | null = null;

  function countCall({ endpointId, key, workspaceId }: Call, costMicros: number) {
    calls.push({ endpointId, key, workspaceId, costMicros });
    if (calls.length > maximumCalls) {
      calls.shift();
    }
    if (costMicros > 0) {
      const tag = `${now().toISOString().slice(0, 10)} ${workspaceId}`;
      spentMicros.set(tag, (spentMicros.get(tag) ?? 0) + costMicros);
    }
  }

  function limitSearches(endpointId: string) {
    const time = now().getTime();
    if (!endpointId.startsWith('dropleads.people.search')) {
      return undefined;
    }
    searchTimes = searchTimes.filter((at) => at > time - minuteMs);
    const [oldest] = searchTimes;
    if (oldest === undefined || searchTimes.length < searchesPerMinute) {
      searchTimes.push(time);
      return undefined;
    }
    const retryAfterSeconds = Math.ceil((oldest + minuteMs - time) / 1000);
    return refuse({ status: 429, code: 'provider_rate_limited', retryAfterSeconds });
  }

  function finish(call: Call, result: ProviderAnswer | null) {
    if (result === null) {
      countCall(call, 0);
      return refuseParameters();
    }
    const tregCallId = `sample-${randomUUID()}`;
    countCall(call, result.costMicros ?? 0);
    store.save(call.key, { tregCallId, answer: result });
    return answer(result, tregCallId, false);
  }

  function chooseBehaviour({ endpointId, fingerprint, key, parameters }: Call) {
    const scripted = interruption ?? scripts.get(endpointId)?.shift();
    if (scripted !== undefined) {
      return scripted;
    }
    const isCompany = ['hunter.domain-finder', 'getleadsio.companies.enrich'].includes(endpointId);
    return isCompany
      ? undefined
      : findSpecialBehaviour(readAskedDomain(parameters), key ?? fingerprint);
  }

  async function behave(call: Call, behaviour: SpecialBehaviour | undefined) {
    switch (behaviour?.kind) {
      case 'refusal':
        countCall(call, 0);
        return refuse(behaviour);
      case 'provider': {
        const { body, costMicros = null, status } = behaviour;
        return finish(call, { status, body, costMicros, isMiss: false });
      }
      case 'hang':
        countCall(call, 0);
        return waitForever(call.request);
      case 'drop':
        countCall(call, 0);
        throw new TypeError('fetch failed');
      case 'answer_then_drop':
        finish(call, answerNormally(call, false, now()));
        throw new TypeError('fetch failed');
      case 'slow':
        await wait(behaviour.ms);
        return finish(call, answerNormally(call, false, now()));
      default:
        return finish(call, answerNormally(call, behaviour?.kind === 'miss', now()));
    }
  }

  async function answerOnce(call: Call) {
    const claim = store.claim(call.key, call.fingerprint);
    switch (claim.kind) {
      case 'replay':
        countCall(call, 0);
        return answer(claim.call.answer, claim.call.tregCallId, true);
      case 'running':
        countCall(call, 0);
        return refuse({ status: 409, code: 'idempotency_in_progress', retryAfterSeconds: 1 });
      case 'other_request':
        countCall(call, 0);
        return refuse({ status: 422, code: 'idempotency_key_reused' });
      case 'claimed':
        break;
    }
    try {
      if (delayMs > 0) {
        await wait(delayMs);
      }
      return limitSearches(call.endpointId) ?? (await behave(call, chooseBehaviour(call)));
    } finally {
      store.release(call.key);
    }
  }

  async function handleCall(request: Request, endpointId: string) {
    if (!isSampleEndpointId(endpointId)) {
      return refuse({ status: 404, code: 'target_not_found' });
    }
    const { headers, method, url } = request;
    const workspaceId = /^workspace=([\w-]{1,100})$/.exec(headers.get('X-Treg-Meta') ?? '')?.[1];
    if (workspaceId === undefined) {
      return refuse({ status: 422, code: 'metadata_invalid' });
    }
    const body = await request.text();
    const parameters = parseParameters(request, endpointId, body);
    if (parameters === undefined || !acceptsRequest(endpointId, method, parameters)) {
      return refuseParameters();
    }
    const maximum = headers.get('X-Treg-Route-Max-Cost');
    const price = readHighestPrice(endpointId, parameters);
    if (maximum !== null && price > Math.round(Number(maximum) * 1e6)) {
      return refuse({ status: 402, code: 'route_max_cost' });
    }
    const fingerprint = `${method} ${url} ${body}`;
    const key = headers.get('Idempotency-Key');
    return answerOnce({ endpointId, key, workspaceId, parameters, fingerprint, request });
  }

  function describeCall(tregCallId: string, isResult: boolean) {
    const call = store.findCall(tregCallId);
    if (call === undefined) {
      return refuse({ status: 404, code: 'call_not_found' });
    }
    return Response.json(
      isResult
        ? { stored: true, response: call.answer.body }
        : { id: tregCallId, charged_micro: call.answer.costMicros ?? 0 },
    );
  }

  function reportSpend() {
    const rows = [...spentMicros].map(([key, cost_micro]) => {
      const [day, workspaceId = ''] = key.split(' ');
      return { day, tag: `workspace=${workspaceId}`, cost_micro };
    });
    return Response.json({ rows });
  }

  function describeEndpoint(endpointId: string) {
    if (!isSampleEndpointId(endpointId)) {
      return refuse({ status: 404, code: 'target_not_found' });
    }
    const usd = readSamplePrice(endpointId) / 1e6;
    return Response.json({
      endpoint: { id: endpointId, cost: { usd }, async: false, blocked: false },
    });
  }

  function handleRecord([area = '', id = '', ...rest]: readonly string[]) {
    if (area === 'calls') {
      return describeCall(id, rest[0] === 'result');
    }
    return area === 'orgs' && rest.join('/') === 'usage/by-tag'
      ? reportSpend()
      : refuse({ status: 404, code: 'target_not_found' });
  }

  return {
    calls,
    interrupt: (answer) => {
      interruption = answer;
    },
    script: (endpointId, answers) => {
      if (!isSampleEndpointId(endpointId)) {
        throw new Error(`${endpointId} is not an endpoint of the sample source.`);
      }
      scripts.set(endpointId, [...(scripts.get(endpointId) ?? []), ...answers]);
    },
    handle: async (request) => {
      const path = new URL(request.url).pathname.split('/').slice(1).map(decodeURIComponent);
      if (path[0] === 'catalog') {
        return describeEndpoint(path[2] ?? '');
      }
      if (request.headers.get('X-Treg-Token') !== token) {
        return refuse({ status: 401, code: 'invalid_token' });
      }
      return path[0] === 'call' ? handleCall(request, path[1] ?? '') : handleRecord(path);
    },
  };
}
