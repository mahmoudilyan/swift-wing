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
