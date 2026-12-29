import {
  hideRowValues,
  listWatchedCompanies,
  readSignalRoom,
  recordHit,
  saveSignalCheckProgress,
} from '@swift-wing/database';
import type { JobCheckProgress, SignalCheckClaim } from '@swift-wing/database';
import { describeJobQuestions, jobPageSize, mostJobCompanies } from '@swift-wing/enrichment';
import type { JobPost, JobQuestion } from '@swift-wing/enrichment';
import { dayMs, matchesJob, readJobKey } from '@swift-wing/shared';
import type { SignalHoldReason, SignalSettings } from '@swift-wing/shared';
import { createJobSource } from './job-source-activities.ts';
import type { JobSourceContext, NewJobPosts } from './job-source-activities.ts';

export type JobSettings = Extract<SignalSettings, { kind: 'job_posted' }>;
export type JobCheck = SignalCheckClaim & {
  claimId: string;
  settings: JobSettings;
  noteStarted: () => void;
};
export type JobStep =
  | { status: 'go_on'; progress: JobCheckProgress }
  | { status: 'finished' }
  | { status: 'lost' }
  | { status: 'postponed'; retryAt: Date };
type Batch = NonNullable<JobCheckProgress['batch']>;
type Failure = Exclude<NewJobPosts, { status: 'answered' }>;
type PageRead = { progress: JobCheckProgress; batch: Batch; cursor: string | null };

export const jobClaimLastsMs = 3 * 60_000;
const hourMs = 60 * 60_000;
const searchableAfterMs = 2 * hourMs;
const firstPeriodMs = hourMs;
const longestPauseMs = 7 * dayMs;
const retryAfterMs = 10 * 60_000;
const mostPostsRead = 1000;
const mostPaidFailures = 3;
const fullReasons: ReadonlySet<SignalHoldReason> = new Set([
  'daily_limit',
  'monthly_limit',
  'no_credits',
]);

function readDay(at: Date) {
  return at.toISOString().slice(0, 10);
}

export function findNextDay(at: Date): Date {
  return new Date(Date.parse(readDay(at)) + dayMs);
}

export function openPeriod({ dueAt, enabledSince, from, progress, to: at }: JobCheck): JobStep {
  if (progress !== null && at.getTime() - Date.parse(progress.to) < longestPauseMs) {
    return { status: 'go_on', progress };
  }
  const to = new Date(at.getTime() - searchableAfterMs);
  const hasStoodStill = at.getTime() - dueAt.getTime() > dayMs;
  const earliest = hasStoodStill ? to.getTime() - longestPauseMs : 0;
  const start = new Date(Math.max(from.getTime(), earliest));
  if (start >= to) {
    const retryAt = new Date(start.getTime() + searchableAfterMs + firstPeriodMs);
    return { status: 'postponed', retryAt };
  }
  const period = { from: start.toISOString(), to: to.toISOString() };
  const since = enabledSince.toISOString();
  return { status: 'go_on', progress: { since, ...period, passed: '', postsRead: 0, batch: null } };
}

function choosePageSize(room: number) {
  return Math.min(room + 1, jobPageSize);
}

function findNextQuestion({ lookIn }: JobSettings, question: JobQuestion) {
  const questions = describeJobQuestions(lookIn);
  return questions[questions.indexOf(question) + 1];
}

export function createJobReader(context: JobSourceContext) {
  const { database, log, now } = context;
  const { findNewJobPosts } = createJobSource(context);

  async function openBatch(check: JobCheck, progress: JobCheckProgress): Promise<JobStep> {
    const { settings, signalId } = check;
    const domains = await listWatchedCompanies(database, {
      ...{ signalId, after: progress.passed, limit: mostJobCompanies },
    });
    const last = domains.at(-1);
    if (last === undefined) {
      return { status: 'finished' };
    }
    const { companies, room } = await readSignalRoom(database, { signalId, domains, at: now() });
    if (room === 0) {
      return { status: 'finished' };
    }
    if (companies.length === 0) {
      return { status: 'go_on', progress: { ...progress, passed: last } };
    }
    const [question = 'title'] = describeJobQuestions(settings.lookIn);
    const { from } = progress;
    const limit = choosePageSize(room);
    const place = { companies, last, question, from, readTo: from, cursor: null };
    const batch = { ...place, limit, paidFailures: 0 };
    return { status: 'go_on', progress: { ...progress, batch } };
  }

  async function recordPost(check: JobCheck, { companies }: Batch, post: JobPost) {
    const { enabledSince, noteStarted, settings, signalId, workspaceId } = check;
    const { companyDomain: domain, link, place, publishedOn, savedAt, title } = post;
    const isWanted =
      companies.includes(domain) &&
      publishedOn >= readDay(enabledSince) &&
      matchesJob(post, settings);
    if (!isWanted) {
      return 'passed';
    }
    const hit = await database.transaction((transaction) =>
      recordHit(transaction, {
        ...{ workspaceId, signalId, at: now(), happenedAt: savedAt },
        dedupeKey: readJobKey({ domain, title, publishedOn }),
        company: { domain, name: '' },
        person: null,
        facts: { kind: 'job_posted', title, place, link, publishedOn },
        source: 'job_post',
      }),
    );
    if (hit.status !== 'recorded') {
      return hit.status === 'signal_off' || hit.status === 'list_deleted' ? 'off' : 'passed';
    }
    if (hit.eventId !== null) {
      noteStarted();
    }
    return hit.holdReason !== null && fullReasons.has(hit.holdReason) ? 'full' : 'passed';
  }

  async function recordSafely(check: JobCheck, batch: Batch, post: JobPost) {
    try {
      return await recordPost(check, batch, post).catch(() => recordPost(check, batch, post));
    } catch (error) {
      const { signalId } = check;
      log('error', 'A job post could not be saved, so it is left out', {
        ...{ signalId, reason: hideRowValues(error) },
      });
      return 'passed';
    }
  }

  async function chooseNext(check: JobCheck, read: PageRead): Promise<JobStep> {
    const { batch, cursor, progress } = read;
    const { settings, signalId } = check;
    const { companies, room } = await readSignalRoom(database, {
      ...{ signalId, domains: batch.companies, at: now() },
    });
    if (room === 0) {
      return { status: 'finished' };
    }
    const question = cursor === null ? findNextQuestion(settings, batch.question) : batch.question;
    if (companies.length === 0 || question === undefined) {
      return { status: 'go_on', progress: { ...progress, passed: batch.last, batch: null } };
    }
    if (cursor !== null && companies.length === batch.companies.length) {
      const next = { ...batch, cursor, paidFailures: 0 };
      return { status: 'go_on', progress: { ...progress, batch: next } };
    }
    const from = cursor === null ? progress.from : batch.readTo;
    const place = { companies, question, from, readTo: from, cursor: null };
    const next = { ...batch, ...place, limit: choosePageSize(room), paidFailures: 0 };
    return { status: 'go_on', progress: { ...progress, batch: next } };
  }

  function keep({ claimId, signalId }: JobCheck, progress: JobCheckProgress) {
    const until = new Date(now().getTime() + jobClaimLastsMs);
    return saveSignalCheckProgress(database, { claimId, signalId, progress, until });
  }

  function leaveOutRest({ signalId }: JobCheck, postsRead: number): JobStep {
    log('warn', 'A signal matches too many job posts, so the rest of its day is left out', {
      ...{ signalId, postsRead },
    });
    return { status: 'finished' };
  }

  async function handleFailure(
    check: JobCheck,
    { batch, progress }: Omit<PageRead, 'cursor'>,
    failure: Failure,
  ): Promise<JobStep> {
    const at = now();
    const soon = new Date(at.getTime() + retryAfterMs);
    const again = { ...batch, from: batch.readTo, cursor: null };
    if (failure.status === 'limit_reached' || !failure.wasPaid) {
      await keep(check, { ...progress, batch: again });
      const retryAt = failure.status === 'failed' ? soon : findNextDay(at);
      return { status: 'postponed', retryAt };
    }
    const postsRead = progress.postsRead + batch.limit;
    if (postsRead >= mostPostsRead) {
      return leaveOutRest(check, postsRead);
    }
    const paidFailures = batch.paidFailures + 1;
    if (paidFailures < mostPaidFailures) {
      const limit = Math.ceil(batch.limit / 2);
      await keep(check, { ...progress, postsRead, batch: { ...again, limit, paidFailures } });
      return { status: 'postponed', retryAt: soon };
    }
    const { signalId } = check;
    log(
      'warn',
      'The job posts of some companies could not be read, so the rest of their day is left out',
      { signalId, companies: batch.companies.length },
    );
    return chooseNext(check, { batch, cursor: null, progress: { ...progress, postsRead } });
  }

  async function readPage(
    check: JobCheck,
    progress: JobCheckProgress,
    batch: Batch,
  ): Promise<JobStep> {
    const { companies, cursor, from, limit, question } = batch;
    const found = await findNewJobPosts({
      ...{ companyDomains: companies, words: check.settings.words, question, limit, cursor },
      ...{ from: new Date(from), to: new Date(progress.to) },
    });
    if (found.status !== 'answered') {
      return handleFailure(check, { batch, progress }, found);
    }
    const { page } = found;
    for (const post of page.posts) {
      const result = await recordSafely(check, batch, post);
      if (result !== 'passed') {
        return { status: result === 'full' ? 'finished' : 'lost' };
      }
    }
    const postsRead = progress.postsRead + Math.max(1, page.paidPosts);
    if (postsRead >= mostPostsRead) {
      return leaveOutRest(check, postsRead);
    }
    const readTo = page.posts.at(-1)?.savedAt.toISOString() ?? batch.readTo;
    const read = {
      progress: { ...progress, postsRead },
      batch: { ...batch, readTo },
      cursor: page.cursor,
    };
    return chooseNext(check, read);
  }

  return async (check: JobCheck, progress: JobCheckProgress): Promise<JobStep> => {
    const { batch } = progress;
    const step = await (batch === null
      ? openBatch(check, progress)
      : readPage(check, progress, batch));
    return step.status === 'go_on' && !(await keep(check, step.progress))
      ? { status: 'lost' }
      : step;
  };
}
