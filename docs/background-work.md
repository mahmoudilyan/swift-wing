# Background work

The worker in `apps/worker` runs everything that must not happen inside a request. The code lives in `packages/workflows`.

## Add work to an area

Each area has one file, `packages/workflows/src/areas/<area>-activities.ts`, that exports a function of type `CreateAreaActivities`. Add the function to the list in `areas.ts`. It receives the database, the data source, the settings, a clock, a log and `signalWithStart`, and returns any of these:

- `activities`: Temporal activities by task queue. The names of the queues are in `task-queues.ts`. The worker polls a queue once an area registers activities for it.
- `maintenance`: jobs that run every minute.
- `purge`: jobs that run once a day, at 02:30 UTC.

Names must be unique within a queue and within a kind of job. The worker refuses to start otherwise.

Export the Temporal workflows of the area from `packages/workflows/src/workflows.ts`.

## Remove the data of a deleted workspace

A workspace is removed for good 30 days after it was deleted. The database removes the records that belong to it. If an area has to do more, for example revoke a token, add a function of type `WorkspaceCleaner` to the list in `packages/workflows/src/areas/workspace-cleaners.ts`. It must be safe to repeat.

Every job that looks for work in all workspaces must skip those with `deleted_at`.

## Rules for jobs

- A job can run twice, or start again after it was cut off. Make it safe to repeat.
- A maintenance job has one minute and one attempt. Work in small batches and leave the rest for the next minute.
- A purge job has one hour for each of its three attempts.
- A job that fails does not stop the others. The workflow then fails and names the jobs that failed.

## Start work from the API

Routes receive `signalWithStart` and `isEnrichmentAvailable`. Save the work in Postgres first, then signal. `signalWithStart` gives up after two seconds, logs the reason and answers `false`. It never throws, so a request succeeds while Temporal is away. A maintenance job must pick up saved work whose signal was lost.

## Schedules

The worker creates the schedules `swift-wing-maintenance` and `swift-wing-purge` at start when they are missing, and leaves existing ones as they are. Delete a schedule in Temporal and restart the worker to create it again.

## Enrichment runs

One workflow, `enrichmentRun`, works on one run and looks up 25 leads at a time. The API, the billing code and a job that runs every minute call `signalRun` after they change a run in Postgres. The workflow reads the run again on each signal, so a lost or repeated signal does no harm.

Postgres holds everything that matters: which leads are left, which lookups were sent, and what they cost. The workflow history holds only IDs, amounts and outcomes, never values of leads. These rules protect the money:

- The price of a lookup is reserved before it is sent, against the limit of the run and the credits of the month.
- A lookup keeps its ID as idempotency key, so a repeated request is charged once.
- A lookup is sent at most three times within 24 hours. Without an answer it is closed at its full price and counts as spent. At the end of the run one more request tries to get the answer back.
- A lookup that was sent goes back to the queue only when treg said that this request was refused and no earlier request is unanswered.

A run that was paused because of a problem on our side goes on by itself. The job `retryPausedRuns` looks every minute, and these rules keep a long outage cheap and quiet:

- Each run has its own wait, in `runs.retry_at`. The next try waits 2 minutes, then twice as long each time, up to 30 minutes. So a run that can never go on holds back no other. All workers share the waits and a restart does not shorten them. The worker that locks a run tries it, the others do nothing.
- One turn tries at most 50 runs. The others follow a minute later.
- A resumed run sends one lead at a time until it gets an answer. That lead is a lookup the customer ordered anyway, and a refused request is free, so there is no paid test call. When it is refused, the run pauses again.
- Every try asks all providers again. A refusal that cost nothing is opened again for the leads that are not finished.
- Until the first answer, a lead whose other providers are away goes back to the queue. It is never closed as failed or not found because of an outage.
- The first answer ends the wait. The run goes on at full speed, and it sets `data_source.answered_at`, which lets all runs that were tried before follow at once.
- Only the reasons `service_unavailable`, `provider_unavailable` and `provider_price` are tried again. A run that a person stopped, or that waits for its limit or for credits, is left alone.
- The email about the pause is sent once per run, however often it is tried.

The lookups of a workflow are such runs too, so its status bar keeps the same promise. `pnpm resume-paused` forgets the waits and resumes every run at once. These runs start with one lead too, so the command does no harm while the problem lasts.

With live lookups, two daily jobs compare the spending that treg reports with the saved costs, and the prices in the catalog with the prices at treg. They log an error for each difference and change nothing.

## Lists of companies

`listBuild` fills lists of people and lists of companies. For companies it reads one page of search results at a time and checks every website before anything is added or paid.

- A company that is gone, uses none of the chosen tools, or turns out to be in another country is left out and costs the customer nothing. One whose website cannot be read is added with "Not confirmed", unless the search says which tools it must not use.
- The credits for the whole order are reserved first. Each saved page settles what it added, and the end releases the rest. A page is saved once, so a retry or a restart of the worker charges nothing twice.
- A country is written only when the source, a phone number, the domain or the website says so. Otherwise it stays empty.
- `companySearch` counts for the New list page. All workspaces share an answer for 24 hours, because it holds only public facts about websites. A workspace can start 60 new searches a day.
- Found companies wait in `list_builds.pending` until their website was checked, so a restarted worker goes on where it stopped and pays for no page of results twice.
- `createSitePace` gives out turns from Postgres. All websites on one platform, or else on one address, share a turn every `STORE_PACE_SECONDS`, over all workers, lists and the weekly checks of signals. An answer that asks to slow down pauses the platform for as long as it says, or for 3 minutes and then twice as long each time, up to an hour. Twenty good answers in a row reset that.
- A company whose platform asked to slow down is tried again. It is never added without a check because of that. After three refusals of its own, or a day in which the platform only refuses, it is reported as not checked.
- `shareSiteChecks` uses a check again for 7 days, and one of a blocked website for a day. A page that broke off is read again.
- `checkSite` in `packages/connections` reads websites. It refuses private addresses, respects `robots.txt` and names itself as `SwiftwingBot` with `APP_URL`. In sample mode it makes up its answers and no request leaves the machine.

## Ad audiences and connected accounts

The queue `audiences` runs four workflows: `audienceSync` sends the changes of a list to one platform, `audienceResult` asks how many people were matched, `audienceRemove` deletes the audience at the platform, and `connectionClose` signs an account out. Each works on one record and gets only its ID.

- A sync compares the leads with the people sent before, and sends only the difference in batches. It saves who is about to be added before each request and the result after it, so a sync that was cut off continues where it stopped.
- The people to send are chosen in Postgres. Sample data, people without a matching detail and people who asked not to be contacted are left out, and the last ones are removed even while the audience is paused.
- Call platforms only through `withAccessToken` from `packages/connections`. It opens the stored token and refreshes it once, however many callers need it. A token never reaches the Temporal history or a log.
- `saveConnection` decides under its lock whether an account replaces another one. The API lets only admins do that, so a member who finishes a sign-in late cannot swap the account either.
- Jobs that run every minute pick up lost signals, changed lists, daily checks and sign-ins that ended. Daily jobs delete old records and encrypt secrets again after a change of the key.

## Workflows that people build

The queue `automations` runs four Temporal workflows: `automationDispatcher` looks for work, `automationEnrollment` takes one lead through its steps, `automationDigest` gathers leads for one Slack message, and `automationTest` rehearses a workflow with one lead. In code they are called automations, to keep them apart from the workflows of Temporal.

Postgres decides everything. Temporal only decides when to look again, so a lost or repeated signal does no harm, and its history holds only IDs.

- There is one dispatcher. It looks every 10 seconds, every 2 seconds while leads are being looked up, and at once after a signal. Several can run at the same time without starting a lead twice.
- An event is delivered in one transaction together with the leads it starts. After 10 failed attempts it is given up, with an error in the log.
- Workflows can start each other. The depth is counted from event to event, and stops at 5.
- A lead finishes the version it started with. Saving a workflow adds a version and never changes an old one.
- Before something is sent, the send is saved under its own ID. After a crash, a HubSpot contact or a webhook is sent again under the same ID. A Slack message is not, because Slack cannot recognize repeats. That lead fails instead, and a person decides.
- A send without an answer is repeated for 24 hours.
- Sample data and people who asked not to be contacted are held back right before sending. The leads still go on to the next step.
- `automationTest` pays for real lookups, but has no activity that could send or change anything.

## Signals

A signal watches for one thing, such as a company that views the pricing page, and starts a workflow when it happens. The area `signals` runs four jobs every minute, and cleans up once a day. `checkJobPosts` and `checkCareersPages` run only with a data source and are explained under [Hiring](#hiring).

- `recordVisits` turns finished visits into signals. A visit is finished after 5 quiet minutes, or after 30 minutes at most. Storing a visit never waits for this job.
- `checkWebsites` reads the home pages of the companies in watched lists, each at most once every 7 days, 5 at a time and in the shared pace of the platform. The first check of a website only sets the starting point. A tool counts as gone after two checks without it, at least 2 days apart, and a page that could not be read, broke off or asked to slow down never counts.
- When more than 30% of the checked websites that used a tool seem to lose it in one round, and at least 3 of them, the job assumes that the check is wrong. It starts nothing and logs an error.
- `recordHit` is the only way to save that a signal happened. It locks the signal, then the list, and saves the lead, the signal and the event together. Running a job again, or in two workers at once, changes nothing.
- A company that is held back is saved with the reason, and starts nothing.
- What happened after a signal is always read from its workflow, never copied. Marking a signal as wrong cancels the steps that have not run yet. Lookups that already ran stay paid.
- Signals that happened are deleted after 365 days, website checks nobody watches after 30, and changes of tools after 90. Careers pages nobody watches are deleted 30 days after they were due, and job titles 90 days after they were last seen.

### What a signal costs

A job post costs 1 credit and a funding round 10. All other signals cost nothing. The prices are in `signalPriceMicros` in `packages/shared/src/tracked-signal.ts`, and `offeredSignalKinds` beside them lists the kinds people can make today. The API and the web app read both. Before you add a kind to that list, give it its fields in `KindFields` in `apps/web/app/signals/counts-when.tsx`. The words for its pages are in `signalKindPlaces` in `describe-signals.ts` beside it.

- `recordHit` charges in the transaction that saves the signal, and writes the price beside it. Checking costs nothing. A signal that is found again, or held back, costs nothing.
- Each paid signal has a limit of credits a month, 100 unless changed. The months are those of the credits, in UTC. Without room under this limit, or without credits in the workspace, the signal is held back as `monthly_limit` or `no_credits`.
- `listCheckableSignals` answers which signals of a kind may be checked now: switched on, room under the limit, credits left or no limit on them, and the list not deleted. Ask it before every check. It locks and reserves nothing, so `recordHit` decides again. A signal goes on by itself when the month changes, the limit is raised or credits are added.
- The price stays paid when somebody marks the signal as wrong, and when the signal is deleted.
- `credit_months` counts what was spent on company lists and on signals apart from people from search. Migration 0016 moved what lists of companies had cost before out of the people. Lists that were already gone could not be moved and still count as people.

Everything that charges locks in one order, so that two workers never wait for each other:

1. the row of the workspace, where its allowance changes
2. signals, by ID
3. lists, by ID
4. credits, by the ID of the workspace
5. leads, signals that happened and events

A transaction that saves signals of several workspaces takes the first locks with `lockSignalsInOrder`, which also locks the credits of the paid ones. Never lock a signal or a list after credits.

### What checks cost us

What we pay a data source for a check is our cost and never uses credits of a customer. `SIGNAL_DAILY_LIMIT_MICROS` is the most that all checks together may spend in a day, counted in UTC.

- Ask a source only through `askSource` of `createSourceBudget`. It reserves the highest price before the call and replaces it with the real one after it. The row of the day is locked while it is counted, so many workers never pass the limit together.
- After a crash, or when the answer does not say what it cost, the reserved price counts until the day is over. The limit can stop checks too early, but never too late.
- At the limit `askSource` answers `limit_reached` and asks nothing. The first time in a day it logs a warning. Release what you claimed, so that the same period is read later.
- Give treg the tag `signalChecksTag` where a lookup gives the ID of its workspace. The daily comparison with treg then compares these costs with the saved ones, apart from every workspace.
- The calls are deleted after 90 days.

### Check a signal once a period

`claimSignalChecks`, `releaseSignalChecks` and `finishSignalCheck` keep a schedule for signals that are checked as a whole, once a period.

- A claim gives the signals of a kind that are due and may be checked, with the period to read, `from` and `to`. The first period starts when the signal was switched on. A claim ends by itself after its time, so a check that crashed is done again for the same period.
- Release a claim when the source did not answer. Nothing of the period is lost. `retryAt` moves the next attempt.
- Finish with `readUntil`, which should be the `to` of the claim or an earlier moment when the source is slow to publish. It never moves back. A finish answers `false` when the claim was lost to another worker.
- `saveSignalCheckProgress` keeps the place inside a period and makes the claim last longer. The next claim gets it back, unless the signal was changed or switched on again. `finishSignalCheck` clears it.

### Which companies a signal watches

`selectWatchedCompanies` in `packages/database` is the one rule for every paid signal that watches a list: the first 1,000 companies that have a website address, in the order in which they came into the list. When one leaves the list, the next one moves up. Read them with `listWatchedCompanies`, up to 100 at a time.

`canBeWatched` in `packages/shared` says for the page how many are watched, how many are over the limit and how many have no website address. `readSignalRoom` says which companies do not rest and are not left out, and how many more signals fit today and this month. Use both for a new kind.

### Hiring

`checkJobPosts` asks the job source once a day for each signal. `findNewJobPosts` in `job-source-activities.ts` answers which new posts these companies have in this period, whoever the provider is. Today it is Hirebase, through treg.

- A period ends two hours ago, because a new post needs up to 90 minutes until it can be found. The next period starts where the last one ended.
- One question names 1 to 100 companies. A question without companies matches every post there is, so `describeJobSearch` refuses it with an error before anything is sent.
- Titles and words are asked in quotes, so the provider never loosens them. If it says that it did anyway, nothing of the answer counts. Our own check of the company, the date and the words decides, and only whole words count.
- "Title or text" takes two questions, because the search in the text leaves out the title. A post that both find makes one signal.
- The key of a signal is the company, the title and the week, starting on Monday. So a job in several places or on several boards counts once.
- A page is as large as the room that is left, plus one post, and at most 100. Its highest price is reserved first.
- After each page the place is saved. A check that failed goes on there after 10 minutes, for the same period. At our own limit of the day it goes on the next day.

Some posts are never read. This is on purpose, and these are the cases:

- The signal has no more room today or this month. The first post without room is saved as held back, with its reason, and the rest of the period is dropped. Reading it later would cost money for posts that are old by then, and fill the room of the next day too. Companies that come later in the list miss their turn on such a day.
- 1,000 posts were read for one signal in one period, for example because one company published the same title in hundreds of places. The log then says "A signal matches too many job posts".
- A company rests or is left out. The source is not asked about it, so its posts are not listed as held back.
- The signal could not be checked for more than a day, because it was at its limit, without credits, or the worker was off. Then only the last 7 days are read.

`checkCareersPages` helps with companies the source does not know.

- The source says for free whether it has posts of a company. Swiftwing asks once, and again after 30 days. A company it knows is never looked up on its own website.
- For the others, `createCareersReader` in `packages/connections` finds the careers page from the home page once a week. It follows `robots.txt` for each address and uses the address safety and the pace of the website checks. An address outside the company's own domain is read only on a known job board.
- Only links that lead to a job count: a job on a known job board, or an address below the careers page. Headings and plain text never do.
- Firecrawl reads the page only when we found no jobs on it, for at most $0.002. When the page is not there for Firecrawl either, it is asked again after a week.
- `careers_pages` and `careers_posts` hold the result once for all workspaces. They hold only what the page shows everybody.
- The first look only sets the starting point. A title counts once, when it is new since the look before, and only for signals that were on at that look. Its date is the day it was first seen, and the page gives no place.
- A look is a new starting point when the last good one is more than 30 days old. The same goes when all titles changed at once and at least 3 are gone or more than 3 are new, because then the website was probably rebuilt.
- Only the title is compared, also for a signal that looks in the text. The form says so.
