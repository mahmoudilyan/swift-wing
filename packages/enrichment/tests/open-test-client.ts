import { createFakeTreg } from '../src/fake-treg/index.ts';
import type { FakeTreg, FakeTregOptions } from '../src/fake-treg/index.ts';
import type { EnrichmentInputs, LookupEndpointId } from '../src/index.ts';
import { createTregClient } from '../src/treg/index.ts';
import type { TregClient, TregLogEvent, TregOutcome } from '../src/treg/index.ts';

export const now = new Date('2026-12-26T22:00:00.000Z');
export const ada: EnrichmentInputs = {
  name: 'Ada Example',
  company: 'Acme',
  domain: 'acme.example',
};
export const crawlEmail: LookupEndpointId = 'crawl4ai.people.email.find';
export const foundAda = {
  kind: 'provider',
  status: 200,
  costMicros: 990,
  body: {
    data: {
      name: 'Ada Example',
      email: { value: 'ada@acme.example', status: 'valid', verified: true },
    },
  },
} as const;

type TestClient = {
  client: TregClient;
  treg: FakeTreg;
  requests: Request[];
  events: TregLogEvent[];
  lookUp: (
    changes?: Partial<Parameters<TregClient['lookUp']>[0]>,
  ) => ReturnType<TregClient['lookUp']>;
};

export function openTestClient(options: FakeTregOptions = {}): TestClient {
  const token = options.token ?? 'secret-token';
  const treg = createFakeTreg({ now: () => now, token, ...options });
  const requests: Request[] = [];
  const events: TregLogEvent[] = [];
  const client = createTregClient({
    url: 'https://treg.example',
    token,
    organizationId: 'org',
    now: options.now ?? (() => now),
    fetch: (request) => {
      requests.push(request.clone());
      return treg.handle(request);
    },
    log: (event) => {
      events.push(event);
    },
  });
  return {
    client,
    treg,
    requests,
    events,
    lookUp: (changes) =>
      client.lookUp({
        endpointId: crawlEmail,
        output: 'work_email',
        inputs: ada,
        workspaceId: 'workspace-1',
        lookupId: 'lookup-1',
        maximumMicros: 990,
        ...changes,
      }),
  };
}

export function sumCosts({ calls }: FakeTreg) {
  return calls.reduce((total, { costMicros }) => total + costMicros, 0);
}

export function readFound<Value>(outcome: TregOutcome<Value>) {
  if (outcome.kind !== 'found') {
    throw new Error(`Expected a value, got ${outcome.kind}.`);
  }
  return outcome.value;
}
