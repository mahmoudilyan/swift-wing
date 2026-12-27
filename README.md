# Swiftwing

Open source lead enrichment with provider waterfalls. A self-hostable alternative to Clay.

## Requirements

- Node.js 24 (`nvm install`)
- pnpm 10 or 11. The exact version is pinned in `package.json` and pnpm switches to it.
- [Temporal CLI](https://docs.temporal.io/cli) to run the worker locally

## Setup

```sh
pnpm install
pnpm --filter @swift-wing/web exec playwright install chromium
cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
```

Start Temporal in one terminal and every app in another:

```sh
temporal server start-dev
pnpm dev
```

The web app runs on <http://localhost:5173> and the API on <http://127.0.0.1:3001/health>.

## Structure

| Path                  | Purpose                                        |
| --------------------- | ---------------------------------------------- |
| `apps/web`            | React, React Router and Mantine web app        |
| `apps/api`            | Fastify HTTP API                               |
| `apps/worker`         | Temporal worker process                        |
| `packages/enrichment` | Waterfall domain logic, free of infrastructure |
| `packages/workflows`  | Temporal workflows and activities              |
| `packages/shared`     | Runtime helpers shared by services             |
| `packages/ui`         | Design system: theme and components            |
| `design`              | Elyx design files, configured in `elyx.json`   |

## Checks

`pnpm verify` builds every package, then runs formatting, lint, types, unit and Temporal tests, and Playwright tests with WCAG 2.2 AA checks. CI runs the same command on every pull request, and `main` only accepts pull requests that pass it.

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
