import type { Page, PageAnswer, PageRequest } from '@swift-wing/connections';
import { collectPath, installSteps, readDomain, writeScriptAddress } from '@swift-wing/shared';
import type { InstallCheck, InstallProblem, InstallStep, Site } from '@swift-wing/shared';
import { findCode } from './find-code.ts';
import type { FoundCode } from './find-code.ts';
import { listTags } from './read-html.ts';
import { allowsScript, allowsSending, readPolicies } from './read-security-policy.ts';

const answerTimeoutMs = 10_000;
const freshVisitMs = 24 * 60 * 60_000;

export type FetchPage = (request: PageRequest) => Promise<PageAnswer>;
export type InstallCheckOptions = {
  appUrl: string | undefined;
  fetchPage: FetchPage;
  now: () => Date;
  userAgent: string;
};
type CheckedSite = Pick<Site, 'domain' | 'lastVisitAt' | 'publicKey'>;
type StepResult = InstallCheck['steps'][number];
type Result = Omit<StepResult, 'step'>;

const passed: Result = { state: 'passed', problem: null };
const fail = (problem: InstallProblem): Result => ({ state: 'failed', problem });
const waitFor = (problem: InstallProblem): Result => ({ state: 'waiting', problem });

function isAnswer(answer: PageAnswer): answer is Page {
  return answer.kind === 'page' && answer.status < 400;
}

async function openSite(domain: string, { fetchPage, userAgent }: InstallCheckOptions) {
  const signal = AbortSignal.timeout(answerTimeoutMs);
  for (const url of [`https://${domain}/`, `https://www.${domain}/`, `http://${domain}/`]) {
    const answer = await fetchPage({ url, userAgent, signal });
    if (isAnswer(answer)) {
      return answer;
    }
    if (signal.aborted) {
      return undefined;
    }
  }
  return undefined;
}

function isAtHome(page: Page, domain: string) {
  const host = readDomain(page.url);
  return host !== undefined && (host === domain || host.endsWith(`.${domain}`));
}

function listPolicies({ headers, text }: Page) {
  const metas = listTags(text, 'meta')
    .filter((tag) => tag.get('http-equiv')?.toLowerCase() === 'content-security-policy')
    .map((tag) => tag.get('content') ?? '');
  return readPolicies([[headers['content-security-policy'] ?? []].flat().join(','), ...metas]);
}

function judgeLoading(
  page: Page,
  code: Extract<FoundCode, { problem: null }>,
  expected: URL | null,
): Result {
  const address = code.address ?? expected;
  if (address === null) {
    return passed;
  }
  const policies = listPolicies(page);
  const pageOrigin = new URL(page.url).origin;
  if (!allowsScript(policies, { address, pageOrigin, nonce: code.nonce })) {
    return fail('script_blocked');
  }
  if (!allowsSending(policies, { address: new URL(collectPath, address), pageOrigin })) {
    return fail('sending_blocked');
  }
  return code.waitsForConsent ? { state: 'passed', problem: 'after_consent' } : passed;
}

function isLoadedElsewhere({ problem }: FoundCode) {
  return problem === 'code_missing' || problem === 'tag_manager';
}

function judgePage(
  page: Page,
  { domain, publicKey }: CheckedSite,
  { appUrl, hasVisits }: { appUrl: string | undefined; hasVisits: boolean },
) {
  if (!isAtHome(page, domain)) {
    return [fail('other_address')];
  }
  if (hasVisits && isLoadedElsewhere(findCode(page.text, page.url, publicKey))) {
    return [passed, passed, passed];
  }
  const code = findCode(page.text, page.url, publicKey);
  if (code.problem !== null && code.isFailure) {
    return [passed, fail(code.problem)];
  }
  const expected = appUrl === undefined ? null : new URL(writeScriptAddress({ appUrl, publicKey }));
  const found =
    code.problem === null
      ? code
      : { problem: null, address: null, nonce: undefined, waitsForConsent: false };
  return [
    passed,
    code.problem === null ? passed : waitFor(code.problem),
    judgeLoading(page, found, expected),
  ];
}

function judgeVisit({ lastVisitAt }: CheckedSite, at: Date): Result {
  const isFresh =
    lastVisitAt !== null && at.getTime() - new Date(lastVisitAt).getTime() < freshVisitMs;
  return isFresh ? passed : waitFor('no_visit');
}

function nameSteps(results: readonly Result[], visit: Result): StepResult[] {
  const hasFailed = results.some(({ state }) => state === 'failed');
  const known: Partial<Record<InstallStep, Result>> = Object.fromEntries(
    installSteps.flatMap((step, index) => {
      const result = results[index];
      return result === undefined ? [] : [[step, result]];
    }),
  );
  return installSteps.map((step) => ({
    step,
    ...(known[step] ?? (hasFailed ? { state: 'skipped' as const, problem: null } : visit)),
  }));
}

export async function checkInstallation(
  site: CheckedSite,
  options: InstallCheckOptions,
): Promise<InstallCheck> {
  const { appUrl, now } = options;
  const startedAt = now();
  const page = await openSite(site.domain, options);
  const at = now();
  const visit = judgeVisit(site, at);
  const hasVisits = visit.state === 'passed';
  const results =
    page === undefined ? [fail('no_answer')] : judgePage(page, site, { appUrl, hasVisits });
  return {
    checkedAt: at.toISOString(),
    host: page === undefined ? null : new URL(page.url).hostname,
    milliseconds: page === undefined ? null : Math.max(0, at.getTime() - startedAt.getTime()),
    steps: nameSteps(results, visit),
  };
}
