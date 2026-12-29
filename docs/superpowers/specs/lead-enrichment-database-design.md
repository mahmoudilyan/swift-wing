# Lead enrichment database design

Status: approved by the owner on 2026-12-26. Nothing here is built yet.

## Intent

Swiftwing users keep leads in a spreadsheet and fill missing data by trying providers in an order they choose. The database must hold the spreadsheet, show what every value cost, and survive crashes without paying twice.

**Goals**

- Store 50,000 rows by 20 columns per sheet within the backlog's time limits.
- Start a lookup only when its price fits the run's spending limit.
- Explain every cell: which providers were tried, what each answered and what it cost.
- Stop, resume and retry a run without repeating an answered lookup.

**Non-goals:** team management, charging customers, customers' own provider keys, server-side undo history, providers that answer later instead of immediately, and the grid and drawer screens.

**This has failed if** a user or Swiftwing is charged twice for one lookup, one customer can spend the whole treg balance, a total does not match its parts, a typed value is lost, or a workspace can read another workspace's leads.

## Decided by the owner

- Postgres, with Drizzle as the ORM.
- Temporal runs the background jobs.
- treg.io supplies the enrichment data, and Swiftwing pays for it from one treg account.
- Screens are designed in Elyx, in the `design/` folder.
- One run fills one column and has its own spending limit.
- Each hosted workspace may spend $10 a month. The owner raises it by hand.
- Existing project rules: kebab-case names, no comments, complexity of at most 10, files of at most 600 lines, unit and Temporal tests on every pull request.

## How the parts fit

| Part     | Job                                                                                  |
| -------- | ------------------------------------------------------------------------------------ |
| Postgres | The only record of sheets, settings, runs, results and cost                          |
| Temporal | Decides what happens next, retries and waits. Its history holds IDs, never lead data |
| treg     | Makes the provider call and reports its charge                                       |

One lookup, start to finish:

1. The workflow asks the `lookupProvider` activity to try one provider for one row.
2. One Postgres transaction reserves the price and saves the lookup and the attempt.
3. The activity calls treg with the lookup ID as the `Idempotency-Key`.
4. One transaction saves the answer and swaps the reservation for the real charge.
5. The workflow stops at an accepted value or moves to the next provider.

If the worker dies between steps 2 and 4, Temporal runs the activity again. It finds the saved attempt and repeats the call with the same key. treg returns the stored answer and charges nothing.

## Approaches considered

### Storing cells

| Approach                                      | Trade-off                                                                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **One record per row, values as JSON (used)** | One read loads a row, and new columns need no migration. Sorting reads the whole sheet                     |
| One record per cell                           | Faster sort on a custom column. Three times the storage, slower search and export                          |
| One Postgres table per sheet                  | Native types and indexes. Changes the database while users work, and Drizzle needs tables known in advance |

The owner confirmed this by approving the document.

Measured on 2026-12-26 with Postgres 18 in Docker on a busy laptop. The sheet had 50,000 rows and 20 columns of 20 characters, beside 200,000 rows from another sheet. Figures are the median of 5 runs.

| Operation                               | JSON per row | Record per cell |
| --------------------------------------- | ------------ | --------------- |
| Storage for 250,000 rows                | 202 MB       | 644 MB          |
| First 200 rows                          | 3 ms         | 6 ms            |
| Last 200 rows                           | 129 ms       | not measured    |
| Sort by a custom column, first 200 rows | 80 ms        | 14 ms           |
| Search every column and count           | 679 ms       | 1,253 ms        |
| Read all 50,000 rows                    | 801 ms       | 2,026 ms        |

With 100-character values, a separate run of the chosen approach took 84 ms for the last 200 rows, 64 ms to sort, and about 1,160 ms each to search and to read everything. These are database times only, without the API, network or browser. The backlog allows 3 seconds for the first rows and 2 seconds for the last row.

JSON keys are small column numbers such as `"7"`. With full column IDs, the same rows took 326 MB instead of 202 MB.

### Using treg

| Approach                                                      | Trade-off                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **Call each provider through treg (used)**                    | The user controls the order and sees every attempt, as the backlog requires    |
| Call treg's automatic route, such as `treg.people.email.find` | Less code. treg picks the order, so user-ordered waterfalls would not exist    |
| Connect to each provider directly                             | No middleman. Every provider needs its own client, key storage and retry rules |

### Who pays treg

| Approach                                         | Trade-off                                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| **One Swiftwing treg account (chosen by owner)** | Customers set nothing up. Swiftwing prepays, so one customer must not drain the balance |
| Each workspace connects its own treg token       | No cost to Swiftwing. Every customer needs a treg account before the first lookup       |

The token is a server setting, `TREG_TOKEN`. People who host Swiftwing themselves set their own.

**Monthly allowance.** `workspaces.monthly_allowance_micros` is the most one workspace may spend in a calendar month, in UTC. Every lookup must fit both the run's limit and the allowance. Empty means unlimited, which suits self-hosting. The hosted service gives every new workspace $10, set by `DEFAULT_MONTHLY_ALLOWANCE_MICROS=10000000`. When that setting is missing, new workspaces are unlimited, so the API logs a warning when it starts without it. This only limits spending. How customers pay Swiftwing is a separate decision.

Swiftwing calls treg's hosted API and does not bundle its code. treg's license forbids using its software in a hosted or embedded service for others without permission.

## Tables

```text
workspaces
├─ workspace_usage           reserved and spent per month
└─ sheets
   ├─ sheet_columns
   ├─ sheet_rows             values as JSON
   │  └─ enriched_cells      last result of each waterfall cell
   ├─ imports
   │  └─ import_rejections
   ├─ waterfall_versions     never changed after saving
   │  ├─ waterfall_inputs    which column feeds which input
   │  └─ waterfall_steps     provider order, prices and rules
   └─ runs                   status, limit, money
      ├─ run_prices          price rises the user accepted
      ├─ run_cells           progress of each row
      │  └─ attempts         what the inspector shows
      └─ lookups             paid calls
```

The full Drizzle schema is in the appendix.

### Rules the database enforces

| Rule                                                      | How                                                             |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| A cell belongs to at most one unfinished run              | Unique index on `run_cells (row_id, held_column_id)` while held |
| Identical inputs make one lookup per provider and pass    | Unique on `lookups (run_id, endpoint_id, input_hash, pass)`     |
| Rows, columns, versions and runs never mix sheets         | Foreign keys that include `sheet_id`                            |
| A column with history cannot be removed by accident       | Foreign keys without cascade                                    |
| A paused run has a reason, and a closed lookup has a cost | Checks                                                          |

These were tested on Postgres 18 with a throwaway script that also ran the reserve and settle steps below. All 37 checks passed, including:

- 500 parallel reservations of $0.007 under a $1.00 limit: exactly 142 accepted.
- 600 parallel reservations of $0.007 across three runs, under a $1.00 monthly allowance: exactly 142 accepted.
- 100 rows with the same input: one lookup, 99 reused at no cost.
- 20 parallel attempts to settle one lookup: counted once.
- Three runs started together on the same 5,000 cells: one started, two were refused.
- Two rows racing to re-send a waiting lookup: one sender and one reservation.
- A typed value and a result saved together, on 20 rows: the typed value won every time.

### Decisions worth knowing

- **Money** is whole micro-dollars, matching treg's `X-Treg-Cost-Micro`. Nothing is rounded before display.
- **A value lives in one place**, `sheet_rows.values`. `enriched_cells` holds the last final state and who supplied the value. Queued and running come from `run_cells`, so ending a run restores the earlier state.
- **A failed re-run keeps the old value.** It updates `status` and `run_id` but not the value, `value_run_id` or `value_endpoint_id`.
- **An edit made during a run wins.** Editing a waterfall cell sets `enriched_cells.edited_at`. Each run copies that mark when it starts. If the mark has changed by the time a result arrives, the result appears only in the inspector. Otherwise the new value is written and the mark is cleared.
- **Column numbers are never reused.** They come from `sheets.next_column_key`.
- **Raw provider answers are not stored.** Swiftwing keeps the value, verification status, reason and treg call ID.
- **IDs** come from `uuidv7()`, which needs Postgres 18 or later.

### Deleting

Deleting a sheet, row or column sets `deleted_at`, so undo can restore it. Deleting a waterfall column or its sheet also ends its unfinished runs. Deleted rows in a run are marked skipped and start no new lookups. After 30 days a daily job, working in batches, does the following:

- **Row:** empties its values, its saved run inputs, and lookup values no remaining row uses. The empty record stays so past run counts still add up.
- **Column:** removes its value from every row. The empty record stays.
- **Sheet:** deletes `enriched_cells`, `runs`, `waterfall_versions`, then the sheet, in that order. Its lookup history goes too, but `workspace_usage` stays, so deleting a sheet never frees allowance.

## Runs

### Which cells are included

The API accepts all rows, filtered rows or selected rows, and saves the exact list in `run_cells`. By default it leaves out found, not found and edited cells. The user can include each group. The estimate is the sum of every included row's enabled step prices.

- One run fills one column. Several columns can run at once as separate runs.
- A run cannot start if it reads a column that another unfinished run fills, or fills a column that one reads, where reading covers input columns and the condition column except a condition on the waterfall's own column.
- Records are inserted in row ID order. A unique violation becomes "these cells are already in a run".
- **Inputs are frozen.** When a row starts, its input values are copied to `run_cells.inputs`. Later edits do not change a lookup already paid for. Only "Retry errors" clears them.
- **Tests** use 1 to 10 chosen rows and unsaved settings. They make real calls, hold no cells and never change the sheet. `runs.column_name` keeps the name when the column does not exist yet.

### How a row ends

Each step can require a verified result, for work email only. Adapters map each provider's answer to `verified`, `unverified` or `no_status`, and only `verified` passes.

| Result of the row                                                      | Cell state |
| ---------------------------------------------------------------------- | ---------- |
| A value was accepted                                                   | Found      |
| No accepted value, and at least one provider failed                    | Error      |
| Providers were asked, none failed, none was accepted                   | Not found  |
| Nobody was asked: condition not met, inputs missing or row cap too low | Skipped    |

`row_limit_micros` is the optional cap per row promised in the current designs. A step that would exceed it is recorded as `over_row_limit` and passed over. If the step's lookup is still `waiting`, it has cost nothing, so the attempt lets go of it. Another row with the same inputs can still use it.

## Money rules

Every change to money locks the month's `workspace_usage` record, then the `runs` record, then the lookup. That order prevents deadlocks. The first lookup of a month creates the usage record.

**Reserve**, in one transaction:

1. Lock the month's usage and the run.
2. If this row, pass and step already has an attempt, look at its lookup. A step saved as skipped has none, so continue with step 3:
   - Closed: return it.
   - `in_progress` and this row owns it: repeat the call. This is the crash path, so it works even when the limit is full or the run is stopping.
   - `in_progress` and another row owns it: wait.
   - `waiting`: go to step 5.
3. If this run already has a `found` or `not_found` lookup for the same provider and inputs, in any pass, reuse it at no cost.
4. If another row has the same provider and inputs in this pass, reuse its closed lookup or wait while it is `in_progress`. If it is `waiting`, take it over by continuing.
5. If the run is not `running`, return `run_not_running`.
6. If `spent + reserved + price` is over the run's limit, return `no_room`. If it is over the workspace's allowance, return `no_allowance`.
7. Add the price to `reserved_micros` on both records. Insert the lookup, or move the `waiting` one to `in_progress` with this row as owner, the current month and the current token's fingerprint. Insert the attempt if it is missing.

When a step that was skipped now gets a lookup, new or reused, its attempt takes that lookup and loses its old outcome and reason. This happens when a row is replayed after an earlier assumed cost was corrected and the step fits again.

**Settle**, in one transaction: lock the usage record for the lookup's `usage_month` and the run, then close the lookup only if it is still `in_progress`. Change both totals only if that update matched, so a late or repeated answer cannot count twice. Only the owning row may repeat or close an open lookup.

**When there is no room**, the row returns to `queued` with the price it needs in `needed_micros`. Rows whose price still fits continue. The run pauses for `spending_limit` or `workspace_allowance` only when no unfinished row fits and nothing is in progress. This avoids pausing because of reservations that later cost nothing.

| What happened                             | Cost saved                   | `cost_source` |
| ----------------------------------------- | ---------------------------- | ------------- |
| treg reports a charge                     | That charge                  | `treg`        |
| A repeated call returns the stored answer | `X-Treg-Original-Cost-Micro` | `treg`        |
| Refused or failed without a charge        | 0                            | `treg`        |
| No answer, so the charge is unknown       | The full reserved price      | `assumed`     |

### Price ceiling

Each call sends the reserved price, in dollars, as `X-Treg-Route-Max-Cost`. treg refuses a call that would reserve more. This limits treg's reservation, not always the final charge, so Swiftwing offers only endpoints that answer immediately and have a fixed maximum price for one result. If a charge is still higher, it is recorded in full and counts towards the limit.

When a price has risen, the run pauses for `provider_price` and shows `blocked_price_micros`. The user can accept it, which adds a `run_prices` record for this run only, or continue without that provider.

### Repeating a call safely

- A call is sent at most three times with the same key, and only within 24 hours of the first send. After that the lookup closes as `unknown`. A 409 does not count as a send, because the first call is still running.
- treg ties keys to the caller, so each lookup keeps `token_fingerprint`, the first 16 characters of the token's SHA-256 hash. If the operator has changed `TREG_TOKEN` since the send, the call is not repeated and closes as `unknown`.
- `unknown` lookups are not bought again in the same pass. Before "Retry errors", Swiftwing tries to recover them, then tells the user how many may already have been charged and asks before paying again.

**Recover an `unknown` lookup:** with a treg call ID, read `/calls/<id>/result` and `/calls/<id>`. Without one, send the same key once more, only with the same token and within 24 hours of the first send. Save by locking the usage record and the run, updating only if the status is still `unknown`, and adding the real cost minus the assumed cost to both `spent_micros` totals.

## Background jobs

Postgres holds the requested state. Temporal signals only say "look again", so a lost signal delays work but cannot lose a request.

**`enrichmentRun`**, workflow ID `enrichment-run-<run id>`:

1. `beginRun` moves `starting` to `running`, resets rows left `running`, clears `needed_micros`, and resolves every lookup still in progress.
2. `nextCells` picks rows in order. Up to 25 are open at once. The workflow passes the IDs it already has, so rows marked `running` but lost in a crash are returned first.
3. Each row works through the enabled steps with `runWaterfall` from `packages/enrichment`, then `settleCell` saves the outcome.
4. The run's status is re-read after every row and every signal. If it is `starting`, because the user resumed while rows were still finishing, the workflow takes no new rows, waits for open ones, then returns to step 1.
5. When nothing is open and the run is paused, stopping, ending or complete, the final status is saved and the workflow ends.

**Long runs:** one Temporal execution is capped at 51,200 events, which a 50,000-row run would exceed. When Temporal suggests it, the workflow stops taking rows, waits for open ones to finish, and continues as new.

**Waiting:** activities return "wait this long" and the workflow uses a timer. Waiting uses no retry attempts and ends early when the run is stopped.

**Starting, resuming, stopping, ending and retrying** all work the same way. The API saves the new status, then calls `signalWithStart` with the fixed workflow ID.

**`maintenance`** runs every minute. It sends the same signal for every run that is `starting`, `running`, `stopping` or `ending`, or that has a lookup in progress. The daily deletion job is separate.

| Activity          | Does                                                                      |
| ----------------- | ------------------------------------------------------------------------- |
| `beginRun`        | Starts or restarts safely after any interruption                          |
| `nextCells`       | Freezes inputs, checks the condition, marks rows running                  |
| `lookupProvider`  | Reserves, calls treg, settles. Returns the outcome without the value      |
| `closeLookup`     | Closes the lookup if `lookupProvider` runs out of attempts                |
| `settleCell`      | Locks the row, checks the run still holds the cell, saves state and value |
| `changeRunStatus` | Moves the run to its next status                                          |

Every activity can safely run twice. The HTTP timeout is 90 seconds and the activity timeout 120 seconds, because some providers typically take almost a minute.

### Run status

```text
starting → running → finished
running  → paused | stopping
stopping → stopped
paused | stopped → starting   resume
finished         → starting   retry errors
paused | stopped → ending → ended
```

- Each change names the expected status and `revision`, and adds 1 to `revision`. A change based on old information does nothing, so a pause cannot overwrite a stop.
- `finished`, `stopped` and `ended` require that no lookup is in progress.
- Cells are released only at `finished` and `ended`. After that no result is saved for the run, tests included.
- When a run pauses, stops or ends, unfinished rows go back to `queued` and keep their frozen inputs.
- Deleting the sheet or column moves any unfinished run to `ending`.
- "Retry errors" takes back its error cells, adds 1 to their `pass` and freezes fresh inputs. It is refused if another run holds one of those cells.

**Several changes in one transaction.** `startRun`, `changeRunStatus` and `saveCellResult` accept an open transaction. Each is safe alone, but the wrong order can deadlock with another call. In one transaction:

1. Start runs first, then change run statuses, then save results. Change several runs in the order of their IDs, or use one transaction for each run.
2. Save at most one result.
3. Do not finish or end a run and start another on the same sheet. Use two transactions.

**Stop can be delayed by saves.** Results being saved do not wait for a status change that is waiting, so a steady stream of saves holds it up. With 25 workers saving without a break, Stop waited until the saves ended, almost 5 seconds, in four of five tries. Rows normally spend most of their time waiting for a provider, which leaves gaps. Measure this delay when building the run engine.

### Answers from treg

`X-Treg-Error: 1` marks treg's own refusals. The code checks that header and the error name before the HTTP status.

| Answer                                                                                                                                                             | Action                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Value that passes the step's rule                                                                                                                                  | Accept and stop                                                                             |
| Value that fails the rule                                                                                                                                          | Record as rejected, next provider                                                           |
| `X-Treg-Result-State: empty`                                                                                                                                       | Record not found, next provider                                                             |
| Provider 4xx, 424, 429 or 5xx                                                                                                                                      | Record a failure with any charge, next provider                                             |
| `share_busy`, `provider_rate_limited`, `org_rate_limit`, `org_concurrency_limit`, `team_backpressure`, `upstream_busy`, or 503 `..._unavailable` for a spend limit | Wait, same provider                                                                         |
| `insufficient_balance`, `funds_required`, `platform_daily_cap_reached` or `member_spend_cap_reached`                                                               | Pause: `service_unavailable`, and alert the operator                                        |
| `route_max_cost`                                                                                                                                                   | Pause: `provider_price`                                                                     |
| Token rejected                                                                                                                                                     | Pause: `service_unavailable`, and alert the operator                                        |
| `tag_spend_cap_reached` or `tag_blocked`                                                                                                                           | Pause: `workspace_allowance`. treg's limit for this customer was reached before Swiftwing's |
| `own_key_required`, `capability_pinned`, `provider_capacity_unavailable`                                                                                           | Pause: `provider_unavailable`. Resume with or without it                                    |
| 409 on a repeated key                                                                                                                                              | Wait, then repeat with the same key                                                         |
| 410 on a repeated key                                                                                                                                              | Read `/calls/<id>/result`, then `/calls/<id>` for the cost. Never send a new key            |
| 451, person opted out                                                                                                                                              | Record `opted_out` and stop this row                                                        |
| 400 or 422 from treg                                                                                                                                               | Record a failure, next provider, and log an error without lead data                         |
| Any other treg error                                                                                                                                               | Pause: `provider_unavailable`                                                               |
| Timeout or lost connection                                                                                                                                         | Follow "Repeating a call safely"                                                            |

When treg refuses or asks to wait without charging, the lookup becomes `waiting`, its send count resets and its reservation is released at once. The exception is a lookup with an earlier send that never got an answer. It may have been charged, so it stays `in_progress` with its reservation, and closes as `unknown` if the token was rejected. `rate_limited_until` lets the page name the provider that rows are waiting for.

**What users see.** treg's balance, token and top-up link belong to Swiftwing. Error bodies from treg are never passed to the API's answers. For `service_unavailable` the page says "Paused because of a problem on our side. Nothing more is being spent." The worker tries these runs again with growing pauses, so they go on by themselves and users need not do anything. [Background work](../../background-work.md#enrichment-runs) has the rules. `pnpm resume-paused` moves every such run back to `starting` at once.

## Access and privacy

- Every query function takes a workspace ID and joins through `sheets.workspace_id`. Tests try to read each table from a second workspace.
- `TREG_TOKEN` is set only on the worker. The API and browser never receive it.
- Every treg request carries `X-Treg-Meta: workspace=<id>`, set in one place in the client. A daily job compares treg's `usage/by-tag` report with `workspace_usage` and alerts the operator if they differ or any spend has no tag.
- treg can also cap spending per tag and day. The hosted service sets a default cap there as a second guard, because treg describes it as advisory.
- Logs and Temporal history never contain tokens or lead values.
- Until Clerk is connected, anyone who can reach the API can see every sheet, so it must stay on the local machine.

## Code layout

| Path                             | Holds                                                                |
| -------------------------------- | -------------------------------------------------------------------- |
| `packages/database/src/schema/`  | Drizzle tables, one file per area: workspace, sheet, waterfall, run  |
| `packages/database/src/queries/` | Query functions. No SQL anywhere else                                |
| `packages/database/migrations/`  | Generated SQL                                                        |
| `packages/treg/`                 | HTTP client, error mapping, and one adapter per provider             |
| `packages/enrichment/`           | Waterfall rules, column loop check, cost estimate. No infrastructure |
| `packages/workflows/`            | Workflows and activities                                             |

- **Versions:** `drizzle-orm` 0.45 and `drizzle-kit` 0.31, the current stable releases. Version 1.0 is still a release candidate and removes the older relational query API, so use only the standard query builder.
- **Column names:** set `casing: 'snake_case'` in both the Drizzle client and its config file.
- **Migrations:** `drizzle-kit generate` during development. A `migrate` command runs once per release, before the API and worker start.
- **Lint exception needed:** Drizzle names files `_journal.json` and `0000_snapshot.json`, which break the kebab-case rule. Exclude only `packages/database/migrations` from ESLint and Prettier.
- **New settings:** `DATABASE_URL`, `TREG_TOKEN`, `DEFAULT_MONTHLY_ALLOWANCE_MICROS`, and `TREG_URL` with `https://treg.to` as its default.

## Tests

- **Unit:** cell states, loop check, cost estimate, and every row of the treg answers table.
- **Database:** real Postgres 18 in a container, because the money rules need parallel connections. The 37 checks already run become the first tests.
- **Temporal:** crash after the answer but before the save, input edited in between, lost signal, stop during a wait, limit pause, price rise, token change, retry errors, and a stop during continue as new.
- **treg:** a local fake server in every pull request, so CI never spends money.

## Build order

Each step is one pull request, with these pass or fail criteria for its Linear issue.

**1. Database package**

- [ ] `pnpm verify` creates an empty Postgres 18, applies every migration and passes.
- [ ] A query using another workspace's ID returns nothing for every table.
- [ ] 500 parallel reservations never exceed the spending limit.
- [ ] 600 parallel reservations across three runs never exceed the workspace's allowance.
- [ ] 20 parallel settlements of one lookup change each total once.

**2. treg client**

- [ ] The worker refuses to start without `TREG_TOKEN` and says which setting is missing.
- [ ] No API response or log line contains the token, treg's balance or its top-up link.
- [ ] Every request the fake server receives has a workspace tag.
- [ ] Every row in the treg answers table has a passing test.

**3. Run engine**

- [ ] Killing the worker after a treg answer but before the save results in one charge and one saved value.
- [ ] A run starts no lookup whose price does not fit its limit.
- [ ] Stop, resume and retry never call a provider again for a row it already answered with the same inputs.
- [ ] Resuming while 25 lookups are still in flight continues the run.
- [ ] With Temporal unreachable when the user presses Stop, Resume or Retry errors, the run continues correctly within 2 minutes of Temporal returning.
- [ ] A 50,000-row run against the fake server finishes without reaching Temporal's history limit.

**4. API, screens and live progress**

- [ ] Counts match the rows in the run and appear within 2 seconds of a row finishing.
- [ ] The displayed provider costs add up exactly to the displayed total.

"Create a table and import a CSV" (SWI-9) needs only step 1.

## Backlog changes this causes

| Backlog item       | Now says                                               | Would say                                                            |
| ------------------ | ------------------------------------------------------ | -------------------------------------------------------------------- |
| 1.3 Landing page   | Users connect provider keys and pay providers directly | No provider keys needed, and up to $10 of lookups a month            |
| 3.2 Providers      | A provider without a key shows "Connect"               | Every listed provider is ready to use                                |
| 3.2 Change a price | Users can change any price                             | Prices come from treg and cannot be edited                           |
| 3.4 Stop rules     | An error moves the row to the next provider            | Except when the person has opted out, which stops the row            |
| 3.4 Row cap        | Not mentioned                                          | Optional cap per row, as the current designs promise                 |
| 4.1 Prices         | A run uses the prices saved when it started            | Unless the user accepts a price rise                                 |
| 4.3 Pauses         | Names the provider                                     | Can also name the monthly allowance or a problem on Swiftwing's side |
| 4.5 Cost           | Calculated from saved prices                           | treg's reported charge                                               |
| 4.6 Retry          | Never asks a provider again for a row it answered      | Asks again if the user corrected that row's inputs                   |
| Run statuses       | Five                                                   | Adds "Ended". Starting shows as running, and ending as stopping      |

## Screens

Designed in Elyx, using the existing table, toolbar and run bar.

| File in `design/`             | Shows                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------- |
| `screens/start-run.elyx`      | Which leads to include, highest cost, spending limit and what is left this month |
| `screens/cell-inspector.elyx` | Every provider asked for one cell, with answer, reason, time and cost            |
| `screens/run-history.elyx`    | Past runs, and one run's results and cost by provider                            |
| `blocks/run-bar-pauses.elyx`  | The run bar for each pause reason                                                |

"Pause run" in the designs is `stopped` here. The `paused` status is for pauses Swiftwing makes itself. Users see both as "Paused".

The leads table design has one run bar for Work email and Phone together. Each column has its own run, so when several run at once the bar adds up their counts and costs, and "Pause run" pauses them all.

The landing page still says "Bring your provider keys and a CSV". That line and the self-hosting text about provider keys need new wording.

## Open question for the owner

Which providers launch first for each of the four outputs? Each must answer immediately and have a fixed price. This does not change the tables and can wait until step 2.

## Left to the builder

Names of query functions, connection pool sizes, how often the API checks for progress, and tuning the 25-row limit from real rate-limit answers.

## Sources

- treg: [integration guide](https://treg.to/integrate.md), [calling reference](https://treg.to/calling.md), [license](https://github.com/superdesigndev/treg/blob/main/LICENSE)
- Temporal: [execution limits](https://docs.temporal.io/workflow-execution/limits), [continue as new](https://docs.temporal.io/develop/typescript/workflows/continue-as-new)
- Drizzle: [changes in version 1](https://orm.drizzle.team/docs/v0-v1-changes)

## Appendix: Drizzle schema

```ts
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);
const instant = () => timestamp({ withTimezone: true });
const now = () => instant().notNull().defaultNow();
const micros = () => bigint({ mode: 'number' });

export const columnKind = pgEnum('column_kind', ['text', 'waterfall']);
export const outputKind = pgEnum('output_kind', [
  'work_email',
  'phone_number',
  'company_domain',
  'job_title',
]);
export const conditionOperator = pgEnum('condition_operator', [
  'is_empty',
  'is_not_empty',
  'equals',
  'contains',
]);
export const chargeBasis = pgEnum('charge_basis', ['lookup', 'result']);
export const runKind = pgEnum('run_kind', ['full', 'test']);
export const runStatus = pgEnum('run_status', [
  'starting',
  'running',
  'paused',
  'stopping',
  'stopped',
  'ending',
  'ended',
  'finished',
]);
export const pauseReason = pgEnum('pause_reason', [
  'spending_limit',
  'workspace_allowance',
  'provider_price',
  'provider_unavailable',
  'service_unavailable',
]);
export const cellStatus = pgEnum('cell_status', [
  'queued',
  'running',
  'found',
  'not_found',
  'error',
  'skipped',
]);
export const lookupStatus = pgEnum('lookup_status', [
  'waiting',
  'in_progress',
  'found',
  'not_found',
  'failed',
  'unknown',
]);
export const costSource = pgEnum('cost_source', ['treg', 'assumed']);
export const verification = pgEnum('verification', ['verified', 'unverified', 'no_status']);
export const attemptOutcome = pgEnum('attempt_outcome', [
  'accepted',
  'rejected',
  'not_found',
  'failed',
  'opted_out',
  'missing_input',
  'over_row_limit',
]);

export const workspaces = pgTable(
  'workspaces',
  {
    id: id(),
    clerkOrganizationId: text().unique(),
    name: text().notNull(),
    monthlyAllowanceMicros: micros(),
    createdAt: now(),
  },
  (t) => [check('workspaces_allowance', sql`${t.monthlyAllowanceMicros} >= 0`)],
);

export const workspaceUsage = pgTable(
  'workspace_usage',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    month: date().notNull(),
    reservedMicros: micros().notNull().default(0),
    spentMicros: micros().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.month] }),
    check('workspace_usage_money', sql`${t.reservedMicros} >= 0 and ${t.spentMicros} >= 0`),
    check('workspace_usage_month', sql`extract(day from ${t.month}) = 1`),
  ],
);

export const sheets = pgTable(
  'sheets',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    name: text().notNull(),
    nextColumnKey: integer().notNull().default(1),
    createdAt: now(),
    deletedAt: instant(),
  },
  (t) => [index().on(t.workspaceId, t.createdAt)],
);

export const sheetColumns = pgTable(
  'sheet_columns',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    key: integer().notNull(),
    kind: columnKind().notNull(),
    name: text().notNull(),
    position: integer().notNull(),
    width: integer().notNull().default(180),
    hidden: boolean().notNull().default(false),
    createdAt: now(),
    deletedAt: instant(),
  },
  (t) => [unique().on(t.sheetId, t.key), unique().on(t.sheetId, t.id)],
);

export const sheetRows = pgTable(
  'sheet_rows',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    position: bigint({ mode: 'number' }).notNull(),
    values: jsonb().$type<Record<string, string>>().notNull().default({}),
    createdAt: now(),
    updatedAt: now(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.sheetId, t.id),
    index('sheet_rows_live')
      .on(t.sheetId, t.position, t.id)
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const imports = pgTable(
  'imports',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    fileName: text().notNull(),
    importedCount: integer().notNull(),
    rejectedCount: integer().notNull(),
    createdAt: now(),
  },
  (t) => [index().on(t.sheetId)],
);

export const importRejections = pgTable(
  'import_rejections',
  {
    importId: uuid()
      .notNull()
      .references(() => imports.id, { onDelete: 'cascade' }),
    lineNumber: integer().notNull(),
    reason: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.importId, t.lineNumber] })],
);

export const waterfallVersions = pgTable(
  'waterfall_versions',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    columnId: uuid(),
    number: integer(),
    output: outputKind().notNull(),
    rowLimitMicros: micros(),
    conditionColumnId: uuid(),
    conditionOperator: conditionOperator(),
    conditionOperand: text(),
    createdAt: now(),
  },
  (t) => [
    unique().on(t.sheetId, t.id),
    unique().on(t.columnId, t.number),
    foreignKey({
      columns: [t.sheetId, t.columnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    foreignKey({
      columns: [t.sheetId, t.conditionColumnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    check('waterfall_versions_saved', sql`(${t.columnId} is null) = (${t.number} is null)`),
    check(
      'waterfall_versions_condition',
      sql`(${t.conditionColumnId} is null) = (${t.conditionOperator} is null)`,
    ),
  ],
);

export const waterfallInputs = pgTable(
  'waterfall_inputs',
  {
    sheetId: uuid().notNull(),
    versionId: uuid().notNull(),
    name: text().notNull(),
    columnId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.name] }),
    foreignKey({
      columns: [t.sheetId, t.versionId],
      foreignColumns: [waterfallVersions.sheetId, waterfallVersions.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.sheetId, t.columnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    index().on(t.columnId),
  ],
);

export const waterfallSteps = pgTable(
  'waterfall_steps',
  {
    versionId: uuid()
      .notNull()
      .references(() => waterfallVersions.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    endpointId: text().notNull(),
    enabled: boolean().notNull().default(true),
    requireVerified: boolean().notNull().default(false),
    priceMicros: micros().notNull(),
    chargeBasis: chargeBasis().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.position] }),
    unique().on(t.versionId, t.endpointId),
    check('waterfall_steps_price', sql`${t.priceMicros} >= 0`),
  ],
);

export const runs = pgTable(
  'runs',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    versionId: uuid().notNull(),
    columnId: uuid(),
    columnName: text().notNull(),
    kind: runKind().notNull(),
    status: runStatus().notNull().default('starting'),
    revision: integer().notNull().default(0),
    pauseReason: pauseReason(),
    blockedEndpointId: text(),
    blockedPriceMicros: micros(),
    skippedEndpointIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    spendingLimitMicros: micros(),
    reservedMicros: micros().notNull().default(0),
    spentMicros: micros().notNull().default(0),
    createdAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    unique().on(t.sheetId, t.id),
    foreignKey({
      columns: [t.sheetId, t.versionId],
      foreignColumns: [waterfallVersions.sheetId, waterfallVersions.id],
    }),
    foreignKey({
      columns: [t.sheetId, t.columnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    index().on(t.sheetId, t.createdAt),
    index().on(t.versionId),
    index('runs_active')
      .on(t.status)
      .where(sql`${t.status} in ('starting', 'running', 'stopping', 'ending')`),
    check('runs_money', sql`${t.reservedMicros} >= 0 and ${t.spentMicros} >= 0`),
    check('runs_pause', sql`(${t.status} = 'paused') = (${t.pauseReason} is not null)`),
  ],
);

export const runPrices = pgTable(
  'run_prices',
  {
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    endpointId: text().notNull(),
    priceMicros: micros().notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.endpointId] })],
);

export const runCells = pgTable(
  'run_cells',
  {
    sheetId: uuid().notNull(),
    runId: uuid().notNull(),
    rowId: uuid().notNull(),
    heldColumnId: uuid(),
    ordinal: integer().notNull(),
    pass: integer().notNull().default(1),
    status: cellStatus().notNull().default('queued'),
    inputs: jsonb().$type<Record<string, string>>(),
    neededMicros: micros(),
    editedAt: instant(),
    changedAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.rowId] }),
    foreignKey({ columns: [t.sheetId, t.runId], foreignColumns: [runs.sheetId, runs.id] }).onDelete(
      'cascade',
    ),
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }),
    foreignKey({
      columns: [t.sheetId, t.heldColumnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    uniqueIndex('run_cells_one_unfinished_run')
      .on(t.rowId, t.heldColumnId)
      .where(sql`${t.heldColumnId} is not null`),
    index().on(t.rowId),
    index().on(t.runId, t.status, t.ordinal),
    index().on(t.runId, t.changedAt),
  ],
);

export const lookups = pgTable(
  'lookups',
  {
    id: id(),
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    endpointId: text().notNull(),
    inputHash: text().notNull(),
    pass: integer().notNull(),
    status: lookupStatus().notNull(),
    ownerRowId: uuid().notNull(),
    usageMonth: date().notNull(),
    tokenFingerprint: text().notNull(),
    sendCount: integer().notNull().default(0),
    sentAt: instant(),
    rateLimitedUntil: instant(),
    reservedMicros: micros().notNull(),
    costMicros: micros(),
    costSource: costSource(),
    servedVia: text(),
    tregCallId: text(),
    value: text(),
    verification: verification(),
    failureReason: text(),
    createdAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    unique().on(t.runId, t.id),
    unique().on(t.runId, t.endpointId, t.inputHash, t.pass),
    index('lookups_open')
      .on(t.runId)
      .where(sql`${t.status} in ('waiting', 'in_progress')`),
    check(
      'lookups_reserved',
      sql`${t.reservedMicros} >= 0 and (${t.status} = 'in_progress' or ${t.reservedMicros} = 0)`,
    ),
    check('lookups_cost', sql`${t.costMicros} >= 0`),
    check(
      'lookups_settled',
      sql`(${t.status} in ('waiting', 'in_progress')) = (${t.costMicros} is null)`,
    ),
    check('lookups_cost_source', sql`(${t.costMicros} is null) = (${t.costSource} is null)`),
  ],
);

export const attempts = pgTable(
  'attempts',
  {
    runId: uuid().notNull(),
    rowId: uuid().notNull(),
    pass: integer().notNull(),
    position: integer().notNull(),
    lookupId: uuid(),
    reused: boolean().notNull().default(false),
    outcome: attemptOutcome(),
    reason: text(),
    createdAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.rowId, t.pass, t.position] }),
    foreignKey({
      columns: [t.runId, t.rowId],
      foreignColumns: [runCells.runId, runCells.rowId],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.runId, t.lookupId],
      foreignColumns: [lookups.runId, lookups.id],
    }).onDelete('cascade'),
    index().on(t.lookupId),
    check(
      'attempts_lookup',
      sql`coalesce(${t.outcome} in ('missing_input', 'over_row_limit'), false) = (${t.lookupId} is null)`,
    ),
  ],
);

export const enrichedCells = pgTable(
  'enriched_cells',
  {
    sheetId: uuid().notNull(),
    rowId: uuid().notNull(),
    columnId: uuid().notNull(),
    status: cellStatus(),
    runId: uuid(),
    valueRunId: uuid(),
    valueEndpointId: text(),
    editedAt: instant(),
    updatedAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.rowId, t.columnId] }),
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.sheetId, t.columnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    foreignKey({ columns: [t.sheetId, t.runId], foreignColumns: [runs.sheetId, runs.id] }),
    foreignKey({ columns: [t.sheetId, t.valueRunId], foreignColumns: [runs.sheetId, runs.id] }),
    index().on(t.columnId, t.status),
    index().on(t.runId),
    index().on(t.valueRunId),
    check(
      'enriched_cells_final',
      sql`${t.status} is null or ${t.status} not in ('queued', 'running')`,
    ),
    check('enriched_cells_reason', sql`${t.status} is not null or ${t.editedAt} is not null`),
  ],
);
```
