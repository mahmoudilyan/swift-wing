# Swiftwing

Open source lead enrichment with provider waterfalls. A self-hostable alternative to Clay.

## Requirements

- Node.js 24 (`nvm install`)
- pnpm 10 or 11. The exact version is pinned in `package.json` and pnpm switches to it.
- [Docker](https://docs.docker.com/get-started/get-docker/) to run Postgres locally and in the tests
- [Temporal CLI](https://docs.temporal.io/cli) to run the worker locally
- A [Clerk](https://clerk.com) application for authentication. A free development instance is enough.

## Setup

```sh
pnpm install
pnpm --filter @swift-wing/web exec playwright install chromium
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
cp packages/database/.env.example packages/database/.env
```

In the [Clerk dashboard](https://dashboard.clerk.com), enable Organizations and require membership. New Clerk applications have it switched off, and Swiftwing keeps the tables of each organization apart.

Add the publishable key and secret key of your Clerk development instance to `apps/web/.env.local` and `apps/api/.env`. The web app, the API and the Playwright tests need them.

Start Postgres, then create the tables. Run the second and third commands again whenever a pull request adds a migration:

```sh
docker compose up --detach --wait
pnpm --filter "./packages/*" run build
pnpm --filter @swift-wing/database migrate
```

The Playwright tests sign in as an existing user. Create it once in the running app: sign up as `swiftwing+clerk_test@example.com`, enter `424242` when asked for a verification code, and create an organization. The tests start their own API and a throwaway Postgres database, so they never touch your local tables.

Start Temporal in one terminal and every app in another:

```sh
temporal server start-dev
pnpm dev
```

The web app runs on <http://localhost:5173> and the API on <http://127.0.0.1:3001/health>.

## Settings

The `.env.example` files list every required setting. These ones have effects worth knowing:

| Setting                            | Where                           | Purpose                                                                                                                                                  |
| ---------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                     | `apps/api`, `packages/database` | Postgres connection. The API does not start without it.                                                                                                  |
| `API_URL`                          | `apps/web`                      | Address of the API. Defaults to `http://127.0.0.1:3001`.                                                                                                 |
| `APP_URL`                          | `apps/web`                      | Public address of the web app, for example `https://swiftwing.example`. Without it, the landing page has no canonical address, sharing image or sitemap. |
| `DEFAULT_MONTHLY_ALLOWANCE_MICROS` | `apps/api`                      | Monthly enrichment allowance of a new workspace, in millionths of a dollar. Without it, new workspaces have no spending limit.                           |

## Structure

| Path                        | Purpose                                        |
| --------------------------- | ---------------------------------------------- |
| `apps/web`                  | React, React Router, Mantine and Clerk web app |
| `apps/api`                  | Fastify HTTP API that verifies Clerk sessions  |
| `apps/worker`               | Temporal worker process                        |
| `packages/database`         | Postgres schema, migrations and queries        |
| `packages/database-testing` | Throwaway Postgres databases for tests         |
| `packages/enrichment`       | Waterfall domain logic, free of infrastructure |
| `packages/workflows`        | Temporal workflows and activities              |
| `packages/shared`           | Runtime helpers shared by services             |
| `packages/ui`               | Design system: theme and components            |
| `design`                    | Elyx design files, configured in `elyx.json`   |

## Checks

`pnpm verify` builds every package, then runs formatting, lint, types, unit, Postgres and Temporal tests, and Playwright tests with WCAG 2.2 AA checks. CI runs the same command on every pull request, and `main` only accepts pull requests that pass it.

The pre-commit hook lints and formats staged files.

## Rules

`pnpm verify` enforces these, and ESLint rules cannot be disabled inline:

- kebab-case for every file and folder, except `README.md`, `LICENSE` and `pull_request_template.md`
- Cyclomatic complexity of at most 10
- At most 600 lines per code file
- No comments
- No type assertions, and no focused or skipped tests

## License

[AGPL-3.0-only](LICENSE)
