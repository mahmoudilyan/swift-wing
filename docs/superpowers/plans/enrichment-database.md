# Enrichment Database Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the usage, waterfall and run tables to `@swift-wing/database`, with the query functions that start runs, reserve and settle money, save results and keep workspaces apart.

**Architecture:** Drizzle tables live in one file per area. Every query function takes the database as its first argument and a workspace ID in its second. Rules that must hold under parallel use are done in one transaction with row locks, always in the order usage, run, sheet row, run cell, lookup.

**Tech Stack:** Postgres 18, `drizzle-orm` 0.45, `drizzle-kit` 0.31, `pg` 8, Vitest 5, Testcontainers 12.

**Spec:** [lead-enrichment-database-design.md](../specs/lead-enrichment-database-design.md). This is step 1 of its build order, without the six tables that SWI-9 adds first.

## Global Constraints

- kebab-case for every file and folder. No comments in code. No type assertions (`as const` is fine), including in tests.
- Complexity of at most 10 per function. At most 600 lines per file.
- Types use `type`, not `interface`. Imports of local files end in `.ts`.
- Money is a whole number of micro-dollars. Never round it.
- `casing: 'snake_case'` in both the Drizzle client and `drizzle.config.ts`.
- Use only Drizzle's standard query builder. Its relational query API is removed in version 1.
- SQL appears only in `packages/database`.
- New dependencies go in the `catalog` of `pnpm-workspace.yaml` and are used as `"catalog:"`.
- Tests run against a real Postgres 18, never a mock. Each test file opens its own empty database with `await openTestDatabase()`.
- A single record that does not exist, or belongs to another workspace, is `undefined`. A list is empty.
- When a locking query joins other tables, name the one table to lock, for example `.for('update', { of: runs })`. A plain `for('update')` also locks `sheets` and causes deadlocks. Only `startRun` and `purgeSheet` lock `sheets`.
- Take each lock in a statement of its own, then read what the decision depends on in later statements. A statement that waited for a lock still sees old data from other tables.
- A change of `run_cells.status` also sets `changed_at`, and a write to `sheet_rows` or `enriched_cells` also sets `updated_at`, to `clock_timestamp()`.

## Not in this plan

Reading CSV files, saving waterfalls from the editor, choosing the next rows of a run, retrying errors, counting sends (`send_count` and `sent_at`), the daily deletion job, and any API route or Temporal code. Later steps add those on top of these functions.

## Before Task 1

SWI-9 (create a table and import a CSV) is on `feat/csv-import`. It already has `packages/database` with the six sheet tables, and this plan uses these parts of it:

- `createDatabase`, `Database` and `migrateDatabase`
- `ensureWorkspace(database, { clerkOrganizationId, monthlyAllowanceMicros })`, which returns the workspace ID
- `findSheetPage` and `findImportPage`, which take `{ workspaceId, sheetId, page, pageSize }`
- `openTestDatabase()` in `tests/open-test-database.ts`, and the Vitest project `database`

Start when that branch passes `pnpm verify`.

1. Create the worktree with superpowers:using-git-worktrees, on a new branch `feat/enrichment-database` from `feat/csv-import`, or from `main` if that has merged.
2. Copy `apps/web/.env.local` from the `feat/csv-import` worktree, or from the main checkout if that is gone. The Playwright tests in `pnpm verify` need its Clerk keys, and git ignores the file.
3. Copy this plan and its spec into `docs/superpowers/` and commit them first, so they travel with the code.
4. Check that the names above have not changed since 2026-12-26. If one has, use the new name.

Docker must be running.

## Review Focus

1. A lookup from "Retry errors" is waiting when the first pass's unknown charge is recovered as found. Trying again must send it, not crash on the attempt that already exists. _(Task 4)_
2. The real charge is higher than the reserved price, so spending ends above the limit. It must be recorded in full, and the next reservation refused. _(Task 4)_
3. Two people start runs where one fills a column the other reads. Exactly one must start. _(Task 3)_
4. A user clears a cell during a run. The empty value must stay when the result arrives. _(Task 5)_
5. A user pauses or ends a run while 25 results are being saved. Nothing may fail or deadlock, and no result may be written after the run ended. _(Task 5)_
6. A run is started with rows that were deleted a moment earlier. Those rows are left out, and a run with nothing left does not start. _(Task 3)_

## File Structure

New or changed in `packages/database/`:

| Path                        | Holds                                                         |
| --------------------------- | ------------------------------------------------------------- |
| `src/schema/workspace.ts`   | Adds `workspaceUsage`                                         |
| `src/schema/waterfall.ts`   | Versions, inputs, steps and their enums                       |
| `src/schema/run.ts`         | Runs, prices, cells, lookups, attempts, enriched cells, enums |
| `src/queries/usage.ts`      | UTC month, reading usage, and locking a month's usage record  |
| `src/queries/runs.ts`       | Reads for waterfalls, runs, cells and attempts                |
| `src/queries/start-run.ts`  | Starting a run                                                |
| `src/queries/run-status.ts` | Allowed status changes                                        |
| `src/queries/lookups.ts`    | Reserve, settle, release, recover                             |
| `src/queries/cells.ts`      | Reading, saving and editing enriched cells                    |
| `src/queries/sheets.ts`     | Adds `purgeSheet`                                             |
| `migrations/`               | Two new generated migrations                                  |
| `tests/`                    | One fixture file, and one or two test files per task          |

---

### Task 1: Usage, waterfall and run tables

**Files:**

- Create: `packages/database/src/schema/{waterfall.ts,run.ts}`
- Create: `packages/database/tests/{sheet-fixture.ts,schema-rules.test.ts}`
- Modify: `packages/database/src/schema/{workspace.ts,index.ts}`

**Interfaces:**

- Consumes: `Database`, `ensureWorkspace`, the six sheet tables, `openTestDatabase`
- Produces: every other table and enum in the spec's appendix, under the same names, and `createSheetFixture`

- [ ] **Step 1: Check the starting point**

Run: `pnpm install && pnpm codegen && pnpm exec vitest run --project database`
Expected: PASS.

- [ ] **Step 2: Write the fixture**

`tests/sheet-fixture.ts` exports:

```ts
type SheetFixture = {
  workspaceId: string;
  sheetId: string;
  emailColumnId: string;
  domainColumnId: string;
  versionId: string;
  rowIds: string[];
};

type SheetFixtureOptions = {
  rowCount?: number;
  workspaceId?: string;
  monthlyAllowanceMicros?: number;
};

export async function createSheetFixture(
  database: Database,
  options?: SheetFixtureOptions,
): Promise<SheetFixture>;
```

It creates a workspace with `ensureWorkspace` and a random organization ID, unless given a workspace ID. Without `monthlyAllowanceMicros` the workspace has no limit. Insert rows with one `insert ... select` from `generate_series`, because one test needs 5,000. The sheet has:

- column key 1, `Work email`, kind `waterfall`, and column key 2, `Domain`, kind `text`
- `rowCount` rows, 5 by default, at positions 1 and up, each with values `{ "2": "example-<position>.com" }`. `rowIds` is in position order.
- waterfall version 1 for `Work email`, output `work_email`, with `Domain` as the input `domain`
- one step: position 1, endpoint `finder`, 7,000 micros, charge basis `lookup`

- [ ] **Step 3: Write the failing test**

`tests/schema-rules.test.ts`. A broken rule surfaces as an error whose `cause` has Postgres's `code` and `constraint`:

```ts
async function violationOf(query: Promise<unknown>) {
  return query.then(
    () => null,
    (error: unknown) => error,
  );
}

test('refuses a run that uses a waterfall from another workspace', async () => {
  const mine = await createSheetFixture(database);
  const theirs = await createSheetFixture(database);
  const error = await violationOf(
    database.insert(runs).values({
      sheetId: mine.sheetId,
      versionId: theirs.versionId,
      columnName: 'Work email',
      kind: 'full',
    }),
  );
  expect(error).toMatchObject({ cause: { code: '23503' } });
});
```

Add one test each, in the same form:

| Test name                                                | Statement                                                                   | `code`  |
| -------------------------------------------------------- | --------------------------------------------------------------------------- | ------- |
| `refuses a waterfall input from another workspace`       | `waterfall_inputs` with my version, the input name `other` and their column | `23503` |
| `refuses a run cell for a row from another workspace`    | `run_cells` with my run and their row                                       | `23503` |
| `refuses an enriched cell that mixes sheets`             | `enriched_cells` with my row, their column and status `found`               | `23503` |
| `refuses to hard delete a column that a waterfall uses`  | delete my `Work email` column                                               | `23503` |
| `refuses to hard delete a workspace that has sheets`     | delete my workspace                                                         | `23503` |
| `refuses a second unfinished run on the same cell`       | two `run_cells` with the same row and `heldColumnId`, different runs        | `23505` |
| `refuses a paused run without a reason`                  | set a run to `paused` with no `pauseReason`                                 | `23514` |
| `refuses a usage month that does not start on the first` | `workspace_usage` with month `2026-12-02`                                   | `23514` |
| `refuses a closed lookup without a cost`                 | a `found` lookup with no `costMicros` and `reservedMicros: 0`               | `23514` |

- [ ] **Step 4: Run it to verify it fails**

Run: `pnpm exec vitest run --project database schema-rules`
Expected: FAIL, because `waterfallVersions` and `runs` are not exported.

- [ ] **Step 5: Add the tables**

Copy the remaining definitions from the spec's appendix without changing any of them. `workspaceUsage` goes in `workspace.ts`. `outputKind`, `conditionOperator`, `chargeBasis` and the three waterfall tables go in `waterfall.ts`. Everything else goes in `run.ts`. Export both new files from `src/schema/index.ts`.

Run: `pnpm --filter @swift-wing/database run generate --name enrichment`
Expected: one new SQL file with 10 `CREATE TABLE` statements and no change to the six existing tables. If it changes one of them, the branch differs from the spec: stop and settle which is right.

- [ ] **Step 6: Run the tests**

Run: `pnpm codegen && pnpm exec vitest run --project database && pnpm --filter @swift-wing/database run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/database && git commit -m "Add usage, waterfall and run tables"
```

---

### Task 2: Reads that stay inside a workspace

**Files:**

- Create: `packages/database/src/queries/{usage.ts,runs.ts,cells.ts}`
- Modify: `packages/database/src/index.ts`
- Test: `packages/database/tests/{workspace-access.test.ts,usage-month.test.ts}`

**Interfaces:**

- Consumes: `findSheetPage`, `findImportPage`, the tables, `createSheetFixture`
- Produces:

```ts
usageMonth(at: Date): string
findUsage(database, input: { workspaceId: string; at: Date }): Promise<{ reservedMicros: number; spentMicros: number; allowanceMicros: number | null } | undefined>
listEnrichedCells(database, input: { workspaceId: string; sheetId: string; rowIds: readonly string[] }): Promise<EnrichedCell[]>
findWaterfall(database, input: { workspaceId: string; versionId: string }): Promise<{ version: WaterfallVersion; inputs: WaterfallInput[]; steps: WaterfallStep[] } | undefined>
findRun(database, input: { workspaceId: string; runId: string }): Promise<{ run: Run; prices: RunPrice[]; counts: Record<CellStatus, number> } | undefined>
listRunCells(database, input: { workspaceId: string; runId: string }): Promise<RunCell[]>
listAttempts(database, input: { workspaceId: string; runId: string; rowId: string }): Promise<{ attempt: Attempt; lookup: Lookup | null }[]>
```

Record types are `typeof table.$inferSelect`. `CellStatus` is the union from the `cellStatus` enum. `usageMonth` returns the first day of the UTC month as `YYYY-MM-DD`. The page showing the sheet calls `findSheetPage`, then `listEnrichedCells` for the rows on that page.

- [ ] **Step 1: Write the failing access test**

`tests/workspace-access.test.ts` fills one workspace so that all 16 tables hold a record of it. Add to the fixture: one import with one rejection, one `finished` run with one `run_prices` record, one run cell, one settled lookup with its attempt, one enriched cell, and one usage record for December 2026.

```ts
const at = new Date('2026-12-15T00:00:00Z');
const page = { page: 1, pageSize: 100 };

function readEverything(workspaceId: string) {
  return Promise.all([
    findUsage(database, { workspaceId, at }),
    findSheetPage(database, { workspaceId, sheetId, ...page }),
    findImportPage(database, { workspaceId, sheetId, ...page }),
    listEnrichedCells(database, { workspaceId, sheetId, rowIds: [rowId] }),
    findWaterfall(database, { workspaceId, versionId }),
    findRun(database, { workspaceId, runId }),
    listRunCells(database, { workspaceId, runId }),
    listAttempts(database, { workspaceId, runId, rowId }),
  ]);
}

test('the owner reads every table', async () => {
  const [usage, sheet, sheetImport, enriched, waterfall, run, cells, attempts] =
    await readEverything(workspaceId);
  expect(usage).toEqual({ reservedMicros: 0, spentMicros: 7000, allowanceMicros: null });
  expect(sheet?.columns.map((column) => column.name)).toEqual(['Work email', 'Domain']);
  expect(sheetImport?.rejections).toHaveLength(1);
  expect(enriched).toMatchObject([{ status: 'found', valueEndpointId: 'finder' }]);
  expect(waterfall).toMatchObject({
    inputs: [{ name: 'domain' }],
    steps: [{ endpointId: 'finder' }],
  });
  expect(run).toMatchObject({
    prices: [{ endpointId: 'finder' }],
    counts: { found: 1, queued: 0 },
  });
  expect(cells).toHaveLength(1);
  expect(attempts).toMatchObject([{ lookup: { value: 'ada@example.com' } }]);
});

test('another workspace reads nothing', async () => {
  const other = await createSheetFixture(database);
  await expect(readEverything(other.workspaceId)).resolves.toEqual([
    { reservedMicros: 0, spentMicros: 0, allowanceMicros: null },
    undefined,
    undefined,
    [],
    undefined,
    undefined,
    [],
    [],
  ]);
});
```

A workspace with no usage record yet reads zeros. Add a test that `findUsage` is `undefined` for a workspace that does not exist.

`tests/usage-month.test.ts` checks `usageMonth`: `2026-12-31T23:59:59Z` gives `2026-12-01`, `2027-01-01T00:00:00Z` gives `2027-01-01`, and `2027-01-01T01:00:00+02:00` gives `2026-12-01`.

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project database`
Expected: FAIL, the query files do not exist.

- [ ] **Step 3: Implement the reads**

Every function joins to `sheets` and filters on `sheets.workspaceId`, including the child reads for steps and prices. `findRun` counts `run_cells` with `group by status` and fills missing statuses with 0. `listAttempts` orders by pass, then position. Export all of them from `src/index.ts`.

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --project database && pnpm --filter @swift-wing/database run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add workspace-scoped database reads"
```

---

### Task 3: Starting runs and changing their status

**Files:**

- Create: `packages/database/src/queries/{start-run.ts,run-status.ts}`
- Modify: `packages/database/src/index.ts`
- Test: `packages/database/tests/{start-run.test.ts,run-status.test.ts}`

**Interfaces:**

- Consumes: the tables, `createSheetFixture`, `findRun`, `listRunCells`
- Produces:

```ts
type StartRunInput = {
  workspaceId: string;
  versionId: string;
  columnName: string;
  kind: 'full' | 'test';
  rowIds: readonly string[];
  spendingLimitMicros: number | null;
};

type StartRunResult =
  | { status: 'started'; runId: string }
  | { status: 'not_found' | 'no_rows' | 'cells_in_use' | 'input_in_use' };

startRun(database, input: StartRunInput): Promise<StartRunResult>

type RunStatusChange = {
  workspaceId: string;
  runId: string;
  revision: number;
  from: RunStatus;
} & (
  | { to: Exclude<RunStatus, 'paused'> }
  | { to: 'paused'; pauseReason: PauseReason; blockedEndpointId?: string; blockedPriceMicros?: number }
);

changeRunStatus(database, change: RunStatusChange): Promise<boolean>
```

- [ ] **Step 1: Write the failing start tests**

`tests/start-run.test.ts`, with a local `start(fixture, overrides?)` that calls `startRun` for all fixture rows with `kind: 'full'` and no limit:

- `starts a run with one queued cell per row`: status `starting`, revision 0, 5 cells `queued`, all holding the email column, ordinals 1 to 5 in the order of `rowIds`.
- `starts only one of three parallel runs on the same 5,000 cells`:

```ts
const results = await Promise.all([start(fixture), start(fixture), start(fixture)]);
expect(results.map((result) => result.status).sort()).toEqual([
  'cells_in_use',
  'cells_in_use',
  'started',
]);
```

- `leaves out deleted rows and rows from another sheet`: 5 rows with one deleted, plus one row ID from another workspace, gives 4 cells.
- `does not start with no rows left`: only a deleted row gives `no_rows` and adds no record to `runs`.
- `does not start on a column that another run reads or fills at the same time`: add a second waterfall column, `Company domain`, whose waterfall fills it, and make it an input of the email waterfall. Start both runs in parallel. Exactly one returns `started` and the other `input_in_use`. Repeat 10 times with new fixtures.
- `a paused test run blocks nobody`: a test run of `Company domain` is paused. A full run that reads that column still starts.
- `a test run holds no cells`: with `kind: 'test'` two runs on the same rows both start, `heldColumnId` is null, and `columnName` is saved.
- `refuses a waterfall it cannot run`: `not_found` for another workspace's version, for a version whose column has `deletedAt`, and for a full run of a version with no column.
- `remembers when a cell was last edited`: set `enriched_cells.edited_at` with `clock_timestamp()` before starting, then check in SQL that `run_cells.edited_at` equals it.

- [ ] **Step 2: Write the failing status tests**

`tests/run-status.test.ts`:

- `applies one of 10 parallel changes`: 10 calls from `running` to `stopping` with the same revision. One returns `true`, and the revision goes up by 1.
- `allows only these changes`: a `test.each` over every pair of statuses, against exactly this list:

| From       | To                                         |
| ---------- | ------------------------------------------ |
| `starting` | `running`, `ending`                        |
| `running`  | `paused`, `stopping`, `finished`, `ending` |
| `stopping` | `stopped`, `ending`                        |
| `paused`   | `starting`, `ending`                       |
| `stopped`  | `starting`, `ending`                       |
| `ending`   | `ended`                                    |

- `does not finish, stop or end while a lookup is in progress`: returns `false` for `finished`, `stopped` and `ended`, and `true` once the lookup is closed.
- `sees a lookup saved while it waited`: an open transaction locks the run and inserts an `in_progress` lookup. A change to `finished` starts and waits. Once the transaction commits, the change returns `false`.
- `frees the cells when a run finishes or ends`: `heldColumnId` becomes null, `finishedAt` is set, and `startRun` works on the same rows again.
- `puts running cells back in the queue when a run pauses or stops`: status `queued`, `inputs` unchanged.
- `keeps the pause reason until the run resumes`: pausing saves the reason, endpoint and price. Moving to `starting` clears all three. Moving from `paused` to `ending` clears them too.
- `ignores another workspace`: returns `false`.

- [ ] **Step 3: Run them to verify they fail**

Run: `pnpm exec vitest run --project database start-run run-status`
Expected: FAIL, the files do not exist.

- [ ] **Step 4: Implement `startRun`**

One transaction:

1. Find the version in the workspace and lock its sheet, which makes starts on one sheet take turns. Then check that the sheet is not deleted. For a full run, the version must also have a column that is not deleted. Otherwise return `not_found`.
2. Return `input_in_use` if an unfinished full run on the sheet fills one of this version's input columns. For a full run, also return it if an unfinished full run reads the column this run fills.
3. Insert the run, then the cells with one `insert ... select` from `unnest(rowIds) with ordinality`, joined to live rows of the sheet and ordered by row ID. Copy `enriched_cells.edited_at` inside that statement. It has microseconds, which a JavaScript `Date` would lose.
4. No cells inserted: roll back and return `no_rows`.
5. A `23505` on `run_cells_one_unfinished_run` becomes `cells_in_use`. Any other error is thrown.

Unfinished means any status except `finished` and `ended`.

- [ ] **Step 5: Implement `changeRunStatus`**

Keep the allowed changes in one constant, `Record<RunStatus, readonly RunStatus[]>`. Lock the run in a statement of its own. Check the workspace, status, revision and open lookups in a later statement, because one that waited for the lock cannot see lookups saved meanwhile. Then update the run and its cells in the same transaction. `finished → starting` belongs to "Retry errors" in the run engine, so it is not allowed here.

- [ ] **Step 6: Run the tests**

Run: `pnpm exec vitest run --project database && pnpm --filter @swift-wing/database run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "Add starting runs and changing their status"
```

---

### Task 4: Reserving and settling money

**Files:**

- Create: `packages/database/src/queries/lookups.ts`
- Modify: `packages/database/src/queries/usage.ts`, `packages/database/src/index.ts`
- Test: `packages/database/tests/{lookups.test.ts,monthly-allowance.test.ts}`

**Interfaces:**

- Consumes: `startRun`, `changeRunStatus`, `usageMonth`, `findRun`, `findUsage`
- Produces:

```ts
type LookupRequest = {
  workspaceId: string;
  runId: string;
  rowId: string;
  pass: number;
  position: number;
  endpointId: string;
  inputHash: string;
  priceMicros: number;
  tokenFingerprint: string;
  at: Date;
};

type Reservation =
  | { kind: 'send'; lookupId: string }
  | { kind: 'repeat'; lookupId: string }
  | { kind: 'closed'; lookupId: string }
  | { kind: 'wait' | 'run_not_running' | 'no_room' | 'no_allowance' | 'not_found' };

type LookupAnswer = {
  status: 'found' | 'not_found' | 'failed';
  costMicros: number;
  value?: string;
  verification?: 'verified' | 'unverified' | 'no_status';
  failureReason?: string;
  servedVia?: string;
  tregCallId?: string;
};

type LookupReference = { workspaceId: string; runId: string; lookupId: string };

reserveLookup(database, request: LookupRequest): Promise<Reservation>
settleLookup(database, input: LookupReference & { rowId: string; answer: LookupAnswer | { status: 'unknown'; failureReason: string; tregCallId?: string } }): Promise<boolean>
releaseLookup(database, input: LookupReference & { rowId: string; rateLimitedUntil: Date | null }): Promise<boolean>
recoverLookup(database, input: LookupReference & { answer: LookupAnswer }): Promise<boolean>
```

`send` means call the provider. `repeat` means this row already sent it, so call again with the same key. `closed` means use the saved answer.

- [ ] **Step 1: Write the failing run-limit tests**

`tests/lookups.test.ts`. Its helper `startRunning(options)` creates a fixture, starts a full run and moves it to `running`. Its helper `reserve(rowIndex, overrides?)` uses endpoint `finder`, position 1, pass 1, price 7,000, a different `inputHash` per row, and `at` in December 2026. `money(run)` returns the run's `reservedMicros` and `spentMicros` and the sum of its lookups' `costMicros`.

```ts
test('500 parallel reservations never exceed the spending limit', async () => {
  const run = await startRunning({ rowCount: 500, spendingLimitMicros: 1_000_000 });
  const reservations = await Promise.all(run.rowIds.map((_, index) => run.reserve(index)));
  const sent = reservations.filter((reservation) => reservation.kind === 'send');
  expect(sent).toHaveLength(142);
  expect(reservations.filter(({ kind }) => kind === 'no_room')).toHaveLength(358);
});
```

The other tests:

- `totals match the lookups once everything is settled`: settle those 142 lookups, every second one at cost 0. Expect 0 reserved and 497,000 spent, equal to the sum of lookup costs.
- `100 rows with the same input make one lookup`: 1 `send` and 99 `wait`. After settling, all 99 get `closed` with the same lookup ID, their attempts have `reused: true`, and 7,000 is spent.
- `20 parallel settlements count once`: exactly one returns `true`, and 7,000 is spent.
- `a crashed row finds its own lookup`: with the limit full and the run `stopping`, the same request returns `repeat` with the same ID. A new row gets `run_not_running`.
- `only the owning row can settle or release`: another row ID returns `false` and changes nothing.
- `an unknown charge keeps the full price`: settling as `unknown` saves 7,000 with source `assumed`. The same row and other rows with that input get `closed` in pass 1, and pass 2 gets `send`.
- `reuses a found answer in a later pass`: pass 2 with the same input gets `closed` and spends nothing.
- `a released lookup holds no money`: status `waiting`, 0 reserved, and `rateLimitedUntil` saved. `sendCount` and `sentAt`, set to 2 and a date beforehand, are back to 0 and null. While the run is `stopping`, trying again gives `run_not_running`. When another row uses the last of the limit, it gives `no_room`.
- `one row takes over a released lookup`: 4 parallel requests from 2 rows give exactly one `send`, and 7,000 is reserved.
- `a waiting retry is sent even if the first pass was recovered meanwhile`: pass 1 settles as `unknown`, pass 2 is reserved and released, pass 1 is recovered as `found`. Asking again in pass 2 gives `send`.
- `10 parallel recoveries correct the total once`: an unknown charge recovered at 3,000 leaves 3,000 spent, with source `treg`.
- `records a charge above the reserved price in full`: with a limit of 10,000, reserve 7,000 and settle at 12,000. Expect 12,000 spent, and `no_room` for the next row.
- `ignores another workspace`: `reserveLookup` gives `not_found`, and the other three return `false`.

- [ ] **Step 2: Write the failing allowance tests**

`tests/monthly-allowance.test.ts`:

- `600 parallel reservations in 3 runs never exceed the allowance`: one workspace with an allowance of 1,000,000 and three sheets of 200 rows. Expect 142 `send` and 458 `no_allowance`. After settling every second one at 0, usage shows 0 reserved and 497,000 spent, equal to the three runs together, and a new row can be sent.
- `a full allowance still repeats a lookup already sent`: allowance 7,000. The second row gets `no_allowance`, and the first row asking again gets `repeat`.
- `each UTC month has its own allowance`: with December full, the same request with `at` in January 2027 gets `send`.
- `a lookup settles in the month it was reserved`: reserve in December, settle after a January reservation exists. December shows the spending, and January is unchanged.
- `a released lookup moves to the month it is sent again`: release in December, reserve again in January, settle as `unknown`, recover at 2,000. December shows 0 and January shows 2,000.
- `no allowance means no monthly limit`: with `null`, 5 rows at 7,000 all get `send`.

- [ ] **Step 3: Run them to verify they fail**

Run: `pnpm exec vitest run --project database lookups monthly-allowance`
Expected: FAIL, `lookups.ts` does not exist.

- [ ] **Step 4: Implement the four functions**

Follow "Money rules" in the spec exactly, including the numbered steps for reserving. These points are easy to get wrong:

- **Lock order** is `workspace_usage`, `runs`, `lookups` in all four functions. Add `lockUsage(transaction, input: { workspaceId: string; month: string })` to `usage.ts`. It inserts the month's record if missing (`on conflict do nothing`), then selects it `for update`.
- **Which month:** reserving uses `usageMonth(request.at)`. The other three read the lookup's saved `usageMonth` before locking. It can change only while the lookup is `waiting`, so check it again in the update's `where`.
- **A waiting lookup this row already tried** goes straight to step 5 of the spec. Do not look for a reusable answer first, because its attempt already exists.
- **Reservations insert the attempt with no outcome.** Task 5 fills it in.
- **`unknown`** takes its cost from the lookup's own `reservedMicros`.
- `reserveLookup` needs more than 10 branches in one function. Split it into finding a saved answer, checking room, and writing the reservation.

- [ ] **Step 5: Run the tests**

Run: `pnpm exec vitest run --project database && pnpm --filter @swift-wing/database run typecheck && pnpm exec eslint --max-warnings 0 packages/database`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "Add lookup reservations and monthly allowance"
```

---

### Task 5: Saving results and edits

**Files:**

- Modify: `packages/database/src/queries/cells.ts`, `packages/database/src/index.ts`
- Test: `packages/database/tests/cells.test.ts`, `packages/database/tests/attempts.test.ts`

**Interfaces:**

- Consumes: `startRun`, `changeRunStatus`, `reserveLookup`, `findSheetPage`, `listEnrichedCells`, `listAttempts`
- Produces:

```ts
type AttemptKey = { workspaceId: string; runId: string; rowId: string; pass: number; position: number };

type CellResult =
  | { status: 'found'; value: string; endpointId: string }
  | { status: 'not_found' | 'error' | 'skipped' };

saveAttemptOutcome(database, input: AttemptKey & { outcome: AttemptOutcome; reason?: string }): Promise<boolean>
saveCellResult(database, input: { workspaceId: string; runId: string; rowId: string; result: CellResult }): Promise<'saved' | 'kept_edit' | 'not_held'>
editCell(database, input: { workspaceId: string; rowId: string; columnId: string; value: string | null }): Promise<boolean>
```

- [ ] **Step 1: Write the failing tests**

`tests/cells.test.ts`, with the tests of `saveAttemptOutcome` in `tests/attempts.test.ts`:

- `saves a found value`: the row has `values['1']`, and its enriched cell has status `found` and endpoint `finder`. The run cell is `found`, and its `changedAt` has moved forward. Saving the same result again changes nothing and returns `saved`.
- `keeps the old value when a later run finds nothing`: after a finished run found a value, a second run saves `not_found`, then a third saves `error`. The value and its endpoint stay, and only the status changes.
- `a typed value always wins`:

```ts
await Promise.all(
  rowIds.flatMap((rowId) => [
    editCell(database, { workspaceId, rowId, columnId: emailColumnId, value: 'typed' }),
    saveCellResult(database, { workspaceId, runId, rowId, result: found }),
  ]),
);
const sheet = await findSheetPage(database, { workspaceId, sheetId, page: 1, pageSize: 20 });
expect(sheet?.rows.map((row) => row.values['1'])).toEqual(rowIds.map(() => 'typed'));
```

- `keeps a cell the user cleared during the run`: `value: null` during the run, then a found result returns `kept_edit`. `values` has no key `1`, and the run cell is still `found`.
- `replaces a value typed before the run`: an edit before `startRun` does not block a found result, and `edited_at` becomes null. Saving the same result again returns `saved`.
- `a failed run leaves a typed value protected`: with an `error` result instead, the typed value and `edited_at` both stay.
- `editing removes the provider from the cell`: after a found result, `editCell` sets the cell's `valueEndpointId` and `value_run_id` to null.
- `editing an ordinary column creates no enriched cell`: editing `Domain` changes `values['2']` only.
- `pausing while 25 results arrive never fails`: set the run's 25 cells to `running` with a direct update, then save 25 results in parallel with one pause. Everything resolves. Repeat 20 times with new fixtures.
- `finishing while 25 results arrive writes nothing late`: the same with a change to `finished`. Every save returns `saved` or `not_held`, and only `saved` rows have a value.
- `editing a deleted sheet does nothing`: `editCell` returns `false`.
- `a run that has ended cannot write`: `not_held`, and nothing changes. The same for a finished run, and for test runs.
- `a test run never changes the sheet`: `saved`, the run cell is `found`, and `values` and enriched cells are unchanged.
- `records skipped steps`: `saveAttemptOutcome` with `missing_input` inserts an attempt with no lookup. With `accepted` it updates the attempt that `reserveLookup` made. With `accepted` and no such attempt it returns `false`.
- `ignores another workspace`: `false`, `not_held` and `false`, with nothing changed.

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project database tests/cells tests/attempts`
Expected: FAIL, the three functions are not exported.

- [ ] **Step 3: Implement the three functions**

`saveCellResult` first locks the run with `for('key share')`, then the sheet row with `for('no key update')`, and only then reads `heldColumnId`. A plain `for('update')` on the row would block the foreign key checks of a run being started and cause a deadlock. Without the run lock, a result deadlocks with a status change or is written after the run ended. `editCell` locks only the sheet row. Then:

- `editCell` returns `false` when the row, its column or its sheet has `deletedAt`. Otherwise it sets or removes the column's key in `values`. For a waterfall column it also sets `enriched_cells.edited_at` to `clock_timestamp()`. `now()` would give the time the transaction began, before it waited for the lock.
- `saveCellResult` always updates the run cell. It writes the sheet only for a full run that still holds the cell, and only if `enriched_cells.edited_at` is null or equals `run_cells.edited_at`. Compare them in SQL.
- Only a `found` result writes the value, its run and its endpoint, and clears `enriched_cells.edited_at`. Any other result changes only `status` and `run_id`.
- A run that is `finished` or `ended` returns `not_held` and changes nothing, and so does a full run whose `heldColumnId` is null. A test run never has a held column, so check `runs.status` and `runs.kind`.
- `saveAttemptOutcome` with `missing_input` or `over_row_limit` removes a `waiting` lookup from the attempt. It locks the run with `for('key share')` first, so the lookup cannot be sent meanwhile. With any other lookup it returns `false`.
- Callers that pass an open transaction follow the order in the spec, under "Several changes in one transaction".

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --project database && pnpm --filter @swift-wing/database run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add saving enrichment results and cell edits"
```

---

### Task 6: Purging a deleted sheet, and the full check

**Files:**

- Modify: `packages/database/src/queries/sheets.ts`, `packages/database/src/index.ts`
- Test: `packages/database/tests/purge-sheet.test.ts`

**Interfaces:**

- Produces: `purgeSheet(database, input: { workspaceId: string; sheetId: string }): Promise<boolean>`

- [ ] **Step 1: Write the failing tests**

- `removes a deleted sheet and everything in it`: fill a sheet as in Task 2's access test, set `deletedAt`, purge. The result is `true`, and no record of that sheet or its run is left in any of the 14 sheet tables.
- `keeps the month's usage`: `findUsage` returns the same values before and after.
- `refuses a sheet that is not deleted`, `refuses a sheet with an unfinished run` and `ignores another workspace`: each returns `false` and removes nothing.

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project database purge-sheet`
Expected: FAIL, `purgeSheet` is not exported.

- [ ] **Step 3: Implement `purgeSheet`**

One transaction: lock the sheet, then delete `enriched_cells`, `runs`, `waterfall_versions` and the sheet, in that order. Foreign keys remove the rest.

- [ ] **Step 4: Run everything**

Run: `pnpm verify`
Expected: exits 0. The log shows the `database` project passing against a new container. Afterwards `docker ps` shows no `postgres:18` container left by the tests. A `testcontainers-ryuk` container may stay for a few seconds and removes itself.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add purging a deleted sheet"
```

Then use superpowers:finishing-a-development-branch. The pull request must show each step 1 criterion from the spec as passing.
