import type { DataSourceProblem } from '@swift-wing/database';
import type { TregClient, TregOutcome } from '@swift-wing/enrichment/treg';

export type ReportProblem = (problem: DataSourceProblem | null) => Promise<boolean>;

function readProblem(outcome: TregOutcome<unknown>): DataSourceProblem | null | undefined {
  if (outcome.kind === 'found' || outcome.kind === 'not_found') {
    return outcome.trace.tregCallId === null ? undefined : null;
  }
  return outcome.kind === 'account_problem' && outcome.reason !== 'workspace_cap'
    ? outcome.reason
    : undefined;
}

export function watchAccount(client: TregClient, reportProblem: ReportProblem): TregClient {
  let known: DataSourceProblem | null | undefined;

  async function watch<Outcome extends TregOutcome<unknown>>(answer: Promise<Outcome>) {
    const outcome = await answer;
    const problem = readProblem(outcome);
    if (problem !== undefined && problem !== known) {
      known = problem;
      if (!(await reportProblem(problem))) {
        known = undefined;
      }
    }
    return outcome;
  }

  return {
    ...client,
    lookUp: (request) => watch(client.lookUp(request)),
    findCompanyDomain: (request) => watch(client.findCompanyDomain(request)),
    verifyEmail: (request) => watch(client.verifyEmail(request)),
    searchPeople: (request) => watch(client.searchPeople(request)),
    countPeople: (request) => watch(client.countPeople(request)),
    searchCompanies: (request) => watch(client.searchCompanies(request)),
    findJobPosts: (request) => watch(client.findJobPosts(request)),
    countJobPosts: (companyDomain) => watch(client.countJobPosts(companyDomain)),
    readWebPage: (request) => watch(client.readWebPage(request)),
    searchFundingNews: (request) => watch(client.searchFundingNews(request)),
    findFundingEvents: (request) => watch(client.findFundingEvents(request)),
  };
}
