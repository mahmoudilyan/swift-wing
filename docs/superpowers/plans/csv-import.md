# Create a table and import a CSV: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user creates a table, empty or from a CSV, and sees what was imported and rejected.

**Architecture:** `packages/database` owns the Drizzle schema and every query. The API parses files, so preview and import share one parser. The web server forwards requests to the API with the Clerk session token.

**Tech stack:** Postgres 18, Drizzle 0.45, `pg`, `csv-parse`, `@fastify/multipart`, React Router, Mantine, Testcontainers, Playwright.

**Spec:** [csv-import-design.md](../specs/csv-import-design.md)

## Global constraints

- kebab-case names, no comments, complexity of at most 10, files of at most 600 lines, no type assertions, no skipped tests.
- Every dependency goes in the pnpm catalog.
- 25 MB, 50,000 rows, 10 preview rows, 100 rows per page, names of 1 to 200 characters.
- Every screen passes the WCAG 2.2 AA checks in light and dark mode.

## Review focus

- Quoted value with a Windows line break: later row numbers stay right.
- File saved by Excel as something other than UTF-8: the reason says how to fix it.
- Header that ends with a separator: the unnamed column is flagged before import.
- File over 25 MB: the user sees the reason, not a connection error.
- Another organization's table ID: 404 on every page.

## Tasks

### 1. Database package

**Files:** `packages/database/{src/schema,src/queries,migrations,tests}`, `packages/database-testing`, `compose.yaml`, `vitest.config.ts`, `eslint.config.js`, `.prettierignore`

**Produces:** `createDatabase(url)`, `migrateDatabase(url)`, `ensureWorkspace`, `createSheet`, `listSheets`, `findSheetPage`, `importSheet`, `findImportPage`; `startPostgres()` and `createEmptyDatabase(url)` for tests.

- [ ] Tests first: migrations apply to an empty Postgres 18; two simultaneous first visits make one workspace; an import saves columns, rows, counts and rejections; a failing import leaves no sheet; every query returns nothing for another workspace; 12,000 rows keep their order.
- [ ] Implement, run, commit.

### 2. CSV reader

**Files:** `apps/api/src/imports/read-csv.ts` and its test

**Produces:** `readCsv(content: Uint8Array): Promise<CsvFile>` with `{ columns: string[]; rows: { lineNumber: number; values: string[]; reason: string | null }[] }`, and `UnreadableFileError`.

- [ ] Tests first: one per rule in "Rules for reading a file", plus the empty, header-only and over-limit files.
- [ ] Implement, run, commit.

### 3. API

**Files:** `packages/shared/src/sheet-contract.ts`, `apps/api/src/sheets/`, `apps/api/src/build-server.ts`

| Request                        | Answer                                  |
| ------------------------------ | --------------------------------------- |
| `GET /sheets`                  | The organization's tables, newest first |
| `POST /sheets`                 | 201 with the new ID                     |
| `GET /sheets/:id?page=`        | Columns, 100 rows and the row count     |
| `POST /sheets/imports/preview` | Columns, 10 rows and the counts         |
| `POST /sheets/imports`         | 201 with the new ID                     |
| `GET /sheets/:id/import?page=` | Counts and 100 rejected rows            |

- [ ] Tests first: each request, 401 without a session, 404 across organizations, 413 over 25 MB, 422 with a reason for unreadable files and no table created.
- [ ] Implement, run, commit.

### 4. Web

**Files:** `apps/web/app/routes/tables/`, `apps/web/app/components/`, `apps/web/app/api.server.ts`, `apps/web/e2e/tables.spec.ts`, `apps/web/playwright.config.ts`

- [ ] Playwright tests first, one per acceptance criterion, with WCAG checks on every page and step.
- [ ] Implement, run, commit.

### 5. Finish

- [ ] README setup steps, `pnpm verify`, independent review, pull request into `feat/clerk-authentication`.
