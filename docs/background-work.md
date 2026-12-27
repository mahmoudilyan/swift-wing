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

With live lookups, two daily jobs compare the spending that treg reports with the saved costs, and the prices in the catalog with the prices at treg. They log an error for each difference and change nothing.

## Ad audiences and connected accounts

The queue `audiences` runs four workflows: `audienceSync` sends the changes of a list to one platform, `audienceResult` asks how many people were matched, `audienceRemove` deletes the audience at the platform, and `connectionClose` signs an account out. Each works on one record and gets only its ID.

- A sync compares the leads with the people sent before, and sends only the difference in batches. It saves who is about to be added before each request and the result after it, so a sync that was cut off continues where it stopped.
- The people to send are chosen in Postgres. Sample data, people without a matching detail and people who asked not to be contacted are left out, and the last ones are removed even while the audience is paused.
- Call platforms only through `withAccessToken` from `packages/connections`. It opens the stored token and refreshes it once, however many callers need it. A token never reaches the Temporal history or a log.
- Jobs that run every minute pick up lost signals, changed lists, daily checks and sign-ins that ended. Daily jobs delete old records and encrypt secrets again after a change of the key.
