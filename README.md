# Swiftwing

Open source lead enrichment with provider waterfalls. A self-hostable alternative to Clay.

## Requirements

- Node.js 24 (`nvm install`)
- pnpm 10 or 11. The exact version is pinned in `package.json` and pnpm switches to it.
- [Docker](https://docs.docker.com/get-started/get-docker/) to run Postgres and Temporal locally, and Postgres in the tests
- A [Clerk](https://clerk.com) application for authentication. A free development instance is enough.

## Setup

```sh
git clone https://github.com/mahmoudilyan/swift-wing.git
cd swift-wing
pnpm install
pnpm --filter @swift-wing/web exec playwright install chromium
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
cp packages/database/.env.example packages/database/.env
```

In the [Clerk dashboard](https://dashboard.clerk.com):

- Enable Organizations and require membership. New Clerk applications have it switched off. Every organization is a workspace, and Swiftwing keeps the lists of each one apart.
- Let users sign in with an email address, a password and an email verification code. The sign-in page offers the code to people who forgot their password.
- Enable Google, and first and last names, to match the design.

Add the publishable key and secret key of your Clerk development instance to `apps/web/.env.local` and `apps/api/.env`. The web app, the API and the Playwright tests need them.

Start Postgres and Temporal, then create the tables. Run the second and third commands again whenever a pull request adds a migration:

```sh
docker compose up --detach --wait
pnpm --filter "./packages/*" run build
pnpm --filter @swift-wing/database migrate
```

Then start every app:

```sh
pnpm dev
```

The web app runs on <http://localhost:5173>, the API on <http://127.0.0.1:3001/health> and the Temporal web interface on <http://localhost:8233>. If you already run Temporal on port 7233, start only Postgres with `docker compose up --detach --wait postgres`.

### Prepare the browser tests

The Playwright tests sign in as an existing user. Create it once in the running app: sign up as `swiftwing+clerk_test@example.com`, enter `424242` when asked for a verification code, and create an organization. The tests start their own API and worker with a throwaway Postgres database and a throwaway Temporal server, so they never touch your local tables, and lookups return made-up data. Every group of tests has its own web app and API, on these ports:

| Group     | Tests                                                           | Ports         | Settings to use others                         |
| --------- | --------------------------------------------------------------- | ------------- | ---------------------------------------------- |
| `app`     | The whole app                                                   | 4317 and 4318 | `E2E_WEB_PORT`, `E2E_API_PORT`                 |
| `billing` | Plans and payments, with a fake Stripe                          | 4327 and 4328 | `E2E_BILLING_WEB_PORT`, `E2E_BILLING_API_PORT` |
| `lists`   | Lists, with made-up leads and a worker with sample data         | 4337 and 4338 | `E2E_LISTS_WEB_PORT`, `E2E_LISTS_API_PORT`     |
| `leads`   | The states of leads, signals and workflows, with an example API | 4347 and 4348 | `E2E_LEADS_WEB_PORT`, `E2E_LEADS_API_PORT`     |
| `ads`     | Ad audiences and integrations, with fake ad platforms           | 4357 and 4358 | `E2E_ADS_WEB_PORT`, `E2E_ADS_API_PORT`         |

`E2E_GROUPS` runs only some of them, for example `E2E_GROUPS=lists,ads pnpm check:e2e`.

### Run everything with sample data

Lookups cost money. To try Swiftwing without an account at a data provider, set this in `apps/worker/.env` and leave `TREG_TOKEN` empty:

```sh
TREG_MODE=sample
```

The worker then makes up people, stores, emails and phone numbers, calls no provider, opens no website, and every page of the app says so. Search for companies that use YouCan to see a list that waits for a busy store platform. A database keeps the kind of data it first received: the worker refuses to start with live lookups on a database that holds sample data, and the other way round. Use a separate database for each. The sample mode is refused when `NODE_ENV` is `production`.

Without `TREG_TOKEN` and `TREG_MODE`, lookups are off and everything else works.

### Runs that pause because of a problem with the data provider

A run pauses by itself when the treg account is out of money or no provider answers. The worker tries again with growing pauses and one lead at a time, which costs nothing while the problem lasts. After the first answer all runs go on by themselves, at most half an hour after you fixed the cause. [Background work](docs/background-work.md#enrichment-runs) explains how.

To let every such run go on at once, build the packages once with `pnpm codegen`, then:

```sh
pnpm resume-paused
```

## What works without other services

Only Clerk, Postgres and Temporal are required. Swiftwing hides or explains what is not set up:

| Service                    | Needed for                                                                     | Without it                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| [treg](https://treg.to)    | Finding people, companies, emails and phone numbers                            | Import, edit, filter and export lists, build workflows, and track signals. The sample mode makes up the rest.           |
| Stripe                     | Selling plans and credits                                                      | Nothing about paying is shown. Every workspace gets its monthly allowance.                                              |
| A mail server (SMTP)       | Emails about failures, credits and first website visits                        | No email is sent. Problems are shown only on the pages they concern.                                                    |
| LinkedIn, Meta, Google Ads | Ad audiences                                                                   | The platform is shown as not set up on this server.                                                                     |
| HubSpot, Slack             | Workflow steps that send leads there, and leaving out the customers in HubSpot | The step and the choice are shown as not set up on this server. Webhooks work without any platform, with a signing key. |
| Calendly                   | Signals about booked and cancelled meetings                                    | The integration and the signal are shown as not set up on this server.                                                  |

## Run it in production

[Hosting](docs/hosting.md) explains how to run everything on one server with Docker, with HTTPS, updates, backups and restore. To run the apps yourself, without Docker:

1. Install Node.js and pnpm, and run `pnpm install --frozen-lockfile`. The build needs the development dependencies too, so do not set `NODE_ENV` yet.
2. Provide a Postgres 18 database and a [Temporal server](https://docs.temporal.io/self-hosted-guide) that answers without TLS on a private network. The Temporal server in `compose.yaml` is only for development.
3. Set the [settings](#settings) as environment variables or in the files `apps/web/.env.local`, `apps/api/.env`, `apps/worker/.env` and `packages/database/.env`. Use the keys of a production instance of Clerk, and set `APP_URL` for all three apps.
4. Build with `pnpm build`. `VITE_CLERK_PUBLISHABLE_KEY` becomes part of the web app here, so build again after changing it.
5. Create or update the tables before each new version starts: `pnpm --filter @swift-wing/database migrate`
6. Start the three processes with `NODE_ENV=production` and keep them running. Each stops cleanly on `SIGTERM`, and the worker finishes its work within 30 seconds.

```sh
pnpm --filter @swift-wing/api start
pnpm --filter @swift-wing/worker start
HOST=127.0.0.1 PORT=3000 pnpm --filter @swift-wing/web start
```

Only the web app has to be reachable from the internet. Put it behind a proxy with HTTPS that passes on the `Host` header. The API listens on `127.0.0.1:3001`. Set `HOST` and `PORT` to change that, and `API_URL` for the web app to match. You can start several of each process.

`GET /health` answers as long as the web app or the API runs. `GET /ready` answers 200 only when Postgres and Temporal can be reached too, and 503 otherwise. The worker answers `GET /ready` on `127.0.0.1` when `HEALTH_PORT` is set.

Set `DEFAULT_MONTHLY_ALLOWANCE_MICROS`, or everybody who signs up can spend the money of your treg account without a limit. Back up Postgres. It holds everything, and Temporal only the work in progress.

## Settings

The `.env.example` files list every required setting. These ones have effects worth knowing:

| Setting                            | Where                                          | Purpose                                                                                                                                                                                                                                                                                |
| ---------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                     | `apps/api`, `apps/worker`, `packages/database` | Postgres connection. The API and the worker do not start without it.                                                                                                                                                                                                                   |
| `TEMPORAL_ADDRESS`                 | `apps/api`, `apps/worker`                      | Address of Temporal. Defaults to `127.0.0.1:7233`. The API also starts and answers while Temporal is away.                                                                                                                                                                             |
| `TEMPORAL_NAMESPACE`               | `apps/api`, `apps/worker`                      | Temporal namespace. Defaults to `default`. Use the same one for both.                                                                                                                                                                                                                  |
| `HEALTH_PORT`                      | `apps/worker`                                  | Port on which the worker answers `GET /ready`. Off without it.                                                                                                                                                                                                                         |
| `TREG_TOKEN`                       | `apps/worker`                                  | Token of the [treg](https://treg.to) account that pays for lookups. Only the worker needs it.                                                                                                                                                                                          |
| `TREG_MODE`                        | `apps/worker`                                  | `live`, `sample` or `off`. Defaults to `live` with a token and to `off` without one.                                                                                                                                                                                                   |
| `TREG_URL`                         | `apps/worker`                                  | Address of treg. Defaults to `https://treg.to`.                                                                                                                                                                                                                                        |
| `TREG_ORG_ID`                      | `apps/worker`                                  | Optional. The treg organization whose usage totals are read, to compare them with the saved costs.                                                                                                                                                                                     |
| `API_URL`                          | `apps/web`                                     | Address of the API. Defaults to `http://127.0.0.1:3001`.                                                                                                                                                                                                                               |
| `APP_URL`                          | `apps/web`, `apps/api`, `apps/worker`          | Public address of the web app, for example `https://swiftwing.example`. Without it, the landing page has no canonical address, sharing image or sitemap. The API and the worker need it for payments, emails and connected accounts, and the worker names it to the websites it reads. |
| `TERMS_URL`, `PRIVACY_URL`         | `apps/web`                                     | Addresses of your terms and privacy policy. The sign-up page mentions them only when both are set.                                                                                                                                                                                     |
| `DEFAULT_MONTHLY_ALLOWANCE_MICROS` | `apps/api`                                     | Monthly enrichment allowance of a new workspace, in millionths of a dollar. Without it, new workspaces have no spending limit.                                                                                                                                                         |
| `STORE_PACE_SECONDS`               | `apps/api`, `apps/worker`                      | Seconds between two visits to online stores on the same platform, over all workspaces. From 0.5 to 600, defaults to 2. Use the same value for both, because the API tells people how long a list takes. See [Lists of companies](#lists-of-companies).                                 |
| `SIGNAL_DAILY_LIMIT_MICROS`        | `apps/worker`                                  | Most that all checks of paid signals together may spend at data sources in a day, in millionths of a dollar. Defaults to 5000000, which is $5. `0` stops every check that costs money. It never uses credits of a workspace.                                                           |
| `SMTP_URL`, `EMAIL_FROM`           | `apps/api`, `apps/worker`                      | Mail server and sender, for example `smtps://user:password@mail.example:465` and `Swiftwing <hello@swiftwing.example>`. Set both, in both apps. Without them no email is sent.                                                                                                         |
| `CLERK_SECRET_KEY`                 | `apps/worker` too                              | The worker needs it to find the addresses of members, and to remove the organization of a workspace that was deleted 30 days ago.                                                                                                                                                      |
| `STRIPE_*`                         | `apps/api`, `apps/worker`                      | See [Plans and payments](#plans-and-payments).                                                                                                                                                                                                                                         |
| `CONNECTION_KEY`, platform keys    | `apps/api`, `apps/worker`                      | See [Connected accounts](#connected-accounts).                                                                                                                                                                                                                                         |
| `AUTOMATION_*`                     | `apps/api`, `apps/worker`                      | See [Webhooks of workflows](#webhooks-of-workflows).                                                                                                                                                                                                                                   |

### Behind a proxy

If a proxy adds HTTPS in front of the web app, set `APP_URL` to the public address. The web app then tells browsers to use only HTTPS for it. The web app refuses forms sent from other websites, requests over 5 MB and imports over 26 MB, so the proxy has to allow 26 MB.

## Plans and payments

Swiftwing sells plans and extra credits through [Stripe](https://stripe.com). This is optional: without the Stripe settings nothing about paying is shown, and every workspace gets its monthly allowance.

Do this once for each environment. Use a separate [sandbox](https://docs.stripe.com/sandboxes) for development.

1. Create one product for each plan, because invoices print its name. Give it a monthly price, and a one-time price for 1,000 more credits. Use one currency for everything.
2. Create a customer portal configuration that shows invoices and lets customers change their payment method, address, tax ID and email, and cancel at the end of the period. Leave changing the subscription off.
3. Limit customers to one subscription in the settings of Checkout, and turn on Smart Retries that end with cancelling the subscription.
4. Add a webhook endpoint for `<APP_URL>/webhooks/stripe` on API version `2026-12-16.endive`, with these events:
   - `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`
   - `customer.updated`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.pending_update_applied`, `customer.subscription.pending_update_expired`
   - `invoice.created`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `invoice.voided`, `invoice.finalization_failed`
   - `payment_method.attached`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `radar.early_fraud_warning.created`
5. Create a restricted key that can write customers, Checkout Sessions, subscriptions, invoices and the customer portal, and read prices, payment methods, payment intents, charges and disputes.

| Setting                       | Where                     | Purpose                                               |
| ----------------------------- | ------------------------- | ----------------------------------------------------- |
| `STRIPE_SECRET_KEY`           | `apps/api`, `apps/worker` | The restricted key.                                   |
| `STRIPE_PLANS`                | `apps/api`, `apps/worker` | The plans, from the smallest to the largest, as JSON. |
| `STRIPE_WEBHOOK_SECRET`       | `apps/api`                | Signing secret of the webhook endpoint.               |
| `STRIPE_PORTAL_CONFIGURATION` | `apps/api`                | ID of the portal configuration.                       |
| `STRIPE_AUTOMATIC_TAX`        | `apps/api`                | `true` lets Stripe Tax add tax. Defaults to `false`.  |

```sh
STRIPE_PLANS='{"plans":[{"key":"basic","name":"Basic","monthlyCredits":1000,"priceId":"price_...","creditPriceId":"price_..."}],"creditPriceWithoutPlanId":null}'
```

`creditPriceWithoutPlanId` is a price for 1,000 credits for workspaces without a plan. With `null` they have to choose a plan first. Never remove a plan that somebody has: add `"retired": true` to hide it from everybody else.

A plan replaces the free allowance. The API refuses to start when `DEFAULT_MONTHLY_ALLOWANCE_MICROS` is missing or gives as many credits as the smallest plan. One credit is 10,000 micros, which is $0.01 of data. Workspaces that exist already keep their allowance until you change it:

```sh
pnpm --filter @swift-wing/api run set-allowance --workspace <id> --to 500
pnpm --filter @swift-wing/api run set-allowance --every-workspace-with 1000 --to 100
```

Stripe Tax collects nothing until you [register](https://docs.stripe.com/tax/registering) in the country of your customer. Leave `STRIPE_AUTOMATIC_TAX` off until then. With it, prices say that tax is added, and credits are always paid on the page of Stripe.

In Clerk, do not let admins delete their organization. Deleting a workspace in Swiftwing ends its plan and can be undone for 30 days. Deleting the organization in Clerk does neither.

## Lists of companies

Under New list, Companies, people choose tools and countries, for example every store on Salla and Zid in the Gulf. They see the number of matches, examples, the price and the time it takes before they pay. The search runs through treg, so it needs `TREG_TOKEN` or the sample mode.

- The worker opens the website of every company before it is added. A company that is gone, moved to another platform or turns out to be in another country is left out and costs the customer nothing. Each added company costs 0.2 credits.
- The treg account pays for every company the search returns, also for those that are left out: $0.012 for a page and $0.0012 for each company on it. A page holds about as many companies as the list needs, 100 at most, so a small list does not pay for companies it cannot use. A search gives up when too little of what it reads can be added, after about $1.32 when nothing can. Counting before a list is made is paid by you too. Answers are shared for 24 hours, and a workspace can start 60 new counts a day.
- The country is often unknown at the source. The page shows both numbers, and a country is written only when the source, a phone number, the domain or the website says so.
- The worker visits the stores of one platform one after another, `STORE_PACE_SECONDS` apart, so 1,000 stores on one platform take about 40 minutes. When a platform asks to slow down, the list waits, says so, and goes on by itself. It gives up after 24 hours.
- The worker follows `robots.txt`, also on careers pages and after a redirect, never opens addresses in private networks, and calls itself `SwiftwingBot/1.0` with your `APP_URL`, so that website owners can reach you. It needs access to the internet on ports 80 and 443.

A check is kept for 7 days and shared by all workspaces, because it holds only what the website shows everybody.

## Columns read from websites

In a list with company domains, Add enrichment column offers WhatsApp, Instagram, TikTok, Snapchat, commercial registration and the tools a store uses. The worker reads them from the website of each lead, without treg, so they cost nobody anything.

- The rules for visiting websites are the same as for lists of companies, and so is the check that is kept for 7 days. A second column of the same list opens no website again.
- A link that belongs to the store platform, such as the TikTok page of Zid, is left out.

## Connected accounts

Settings, Integrations shows the website script, connected accounts and webhooks in one place, each with its state and what uses it. There, people can connect LinkedIn, Meta and Google Ads to send a list to an ad audience, HubSpot and Slack for workflows and signals, and Calendly for signals about meetings. Each platform is optional. It can be connected once its ID and secret, `CONNECTION_KEY` and `APP_URL` are set. Give the API and the worker the same values. Every member can connect an account and sign in to it again. Only an admin can disconnect it or put another account in its place, because that stops the audiences, workflows and signals of the whole team. Swiftwing makes the audiences again in another ad account. The old ones stay where they were, and nobody can be taken out of them any more, so the choice asks to delete them there.

Create an app at each platform you want to offer and allow the redirect address `<APP_URL>/connect/<platform>/callback`, where `<platform>` is `linkedin`, `meta`, `google_ads`, `hubspot`, `slack` or `calendly`. Until a platform approved your app, only its test users can connect:

| Platform   | Settings                                           | What the platform has to approve                                                                                                                                                                             |
| ---------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| LinkedIn   | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`     | The Advertising API, then Matched Audiences, with the scopes `r_ads` and `rw_dmp_segments`, and Sign In with LinkedIn using OpenID Connect. Without refresh tokens, people sign in again every 60 days.      |
| Meta       | `META_APP_ID`, `META_APP_SECRET`                   | Business verification, and `ads_management` with Advanced Access.                                                                                                                                            |
| Google Ads | `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET` | The scopes `datamanager` and `adwords`, and access to the Google Ads API. Turn on the Data Manager API as well.                                                                                              |
| HubSpot    | `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET`       | An app on HubSpot's developer platform, as described [below](#the-hubspot-app). HubSpot limits installs until it lists the app.                                                                              |
| Slack      | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`           | A public app with the bot scopes `chat:write`, `chat:write.public`, `channels:read` and `groups:read`. Slack shows a warning until it was reviewed.                                                          |
| Calendly   | `CALENDLY_CLIENT_ID`, `CALENDLY_CLIENT_SECRET`     | An OAuth app with the scopes `users:read`, `scheduled_events:read` and `webhooks:write`. An app has exactly one redirect address, so make a Sandbox app for development and a Production app for the server. |

Two settings are optional: `LINKEDIN_API_VERSION` is the version of the LinkedIn API and defaults to `202611`. `META_LOGIN_CONFIG_ID` is the ID of a configuration of Facebook Login for Business, which replaces the usual Facebook sign-in.

### The HubSpot app

HubSpot does not allow new apps of the old public kind any more: [since May 26, 2026 for new accounts and since June 23, 2026 for all others](https://developers.hubspot.com/changelog/legacy-public-app-creation-sunset). Existing ones keep working. A new app is a project that you upload with the HubSpot command line tool:

1. [Install the tool and sign in](https://developers.hubspot.com/docs/developer-tooling/local-development/hubspot-cli/install-the-cli) with `hs account auth`. Run `hs project create`, and choose an app, the marketplace as distribution and OAuth.
2. Fill in `auth` in [`app-hsmeta.json`](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/app-configuration):

   ```json
   {
     "type": "oauth",
     "redirectUrls": ["https://app.example.com/connect/hubspot/callback"],
     "requiredScopes": [
       "oauth",
       "crm.objects.contacts.read",
       "crm.objects.contacts.write",
       "crm.schemas.contacts.read"
     ],
     "optionalScopes": ["crm.objects.companies.read"],
     "conditionallyRequiredScopes": []
   }
   ```

3. Upload it with `hs project upload`. The client ID and the client secret are [on the Auth tab of the app](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/manage-apps-in-hubspot) in HubSpot, under Development, Projects.

HubSpot [limits how many accounts can install the app](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/manage-apps-in-hubspot#installation-limits). Developer test accounts do not count:

| Distribution                                 | Accounts                                  |
| -------------------------------------------- | ----------------------------------------- |
| `marketplace`, not listed yet                | 25                                        |
| `marketplace`, listed after HubSpot's review | No limit                                  |
| `private`                                    | 10, each added to a list in the app first |

Swiftwing reads contacts and companies to leave out customers from signals, and to answer in a workflow whether HubSpot has a lead already. Reading companies is the optional scope `crm.objects.companies.read`. Add it to an app you made earlier too, before you update Swiftwing. An account that was connected before keeps sending contacts. Only the two new choices ask an admin to sign in once more, and say so beside the choice.

A customer is a person or a company with the lifecycle stage Customer. That holds when the stage was renamed, but not for a stage you added yourself. A contact counts through its companies as well. A company is found by its main domain, not by the additional domains HubSpot can keep.

Calendly sends its messages to `<APP_URL>/webhooks/calendly/<ID>`, so `APP_URL` has to be a public address with HTTPS. Calendly refuses `localhost`. The signing key that Calendly shows for the app is not needed, because Swiftwing makes one for each connected account.

`CONNECTION_KEY` encrypts the tokens of connected accounts in the database. Create it once and keep it safe. Without it everybody has to connect again:

```sh
openssl rand -base64 32
```

To change the key, move the old one to `CONNECTION_KEY_PREVIOUS`, set a new `CONNECTION_KEY`, and restart the API and the worker. A daily job encrypts everything again. Remove the old key once the worker logs `Checked which key the stored secrets use` with `remaining` at 0.

Sample data is never sent to a platform. Google Ads only accepts details that people gave you themselves, so it never receives emails or phone numbers that Swiftwing found.

## Webhooks of workflows

A workflow can send each lead to a web address. This is off until the API and the worker have the same signing key of at least 32 characters:

| Setting                             | Where                     | Purpose                                                                                                                                               |
| ----------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTOMATION_SIGNING_KEY`            | `apps/api`, `apps/worker` | Makes a signing secret for each workspace. Create it with `openssl rand -base64 32`. Changing it changes every secret.                                |
| `AUTOMATION_ALLOW_PRIVATE_WEBHOOKS` | `apps/api`, `apps/worker` | `true` also allows `http:` and addresses in private networks. Defaults to `false`. Set it only when everybody who can sign in may reach your network. |

Each request is a `POST` with JSON and these headers:

| Header                | Value                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `Swiftwing-Id`        | ID of this delivery. It stays the same when the request is repeated, so use it to ignore repeats.                |
| `Swiftwing-Timestamp` | Unix time in seconds at which the request was sent.                                                              |
| `Swiftwing-Signature` | `sha256=` and the HMAC-SHA256, in hex, of the timestamp, a dot and the body, with the signing secret as the key. |

The step's panel shows the signing secret of the workspace. Check the signature against the unchanged body, and refuse old timestamps. An answer with status 2xx counts as delivered. After 408, 425, 429, 5xx or no answer within 10 seconds, the request is repeated for up to 24 hours. Redirects are not followed.

## Website script

Under Settings, Website script, a workspace gets a line of code for its own website. The web app serves the script at `/signals.js` and takes visits in at `/collect`, so both have to be reachable from the internet at `APP_URL`, over HTTPS. The API can stay private. Without `APP_URL`, the code names the address the page was opened at.

- The proxy in front of the web app has to pass on `X-Forwarded-For`. Behind a second proxy, such as a content delivery network, set the header to the address of the visitor alone. Otherwise all visitors count as one address. It is compared with the office addresses a workspace leaves out, and counted in memory for a minute so that one address cannot use up the limits. It is never stored or logged.
- `/collect` takes up to 16 KB for each message and always answers 204, also when it keeps nothing.
- A website can send 1,200 events a minute, a visitor 60, one internet address 300, and 100,000 events are kept each month.
- Parts of a page address that hold an email address or a long random code are replaced by `…`. Of the page a visitor came from, only the website is kept.
- The worker deletes visits without an email after 30 days, all others after 90 days, and the visits of a removed website at its next daily cleanup.
- Reading the work email from sent forms is off until an admin turns it on. Browsers that send Global Privacy Control or Do Not Track are never watched.

## Signals

A signal watches for one thing and starts actions when it happens: a company views a page, somebody sends a form, a company in a list publishes a job post, raises money, or starts or stops using a tool, or somebody books or cancels a meeting. The actions are the steps of a workflow, so what they need is under [What works without other services](#what-works-without-other-services).

| Signal                       | Needs                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| Views a page, sends a form   | The [website script](#website-script) on the website of the workspace                      |
| Starts or stops using a tool | A list with company domains. The worker reads each website once every 7 days, without treg |
| Hires for a role             | A list with company domains, and `TREG_TOKEN` or the sample mode                           |
| Raises money                 | A list with company domains, and `TREG_TOKEN` or the sample mode                           |
| Books or cancels a meeting   | A connected Calendly account, and `APP_URL` as a public address with HTTPS                 |

- A visit names a company only after somebody gave a work email, in a form or by signing in. All other visits are counted without a name. Swiftwing never guesses a company from an internet address.
- A finished visit becomes a signal about 5 minutes after its last page.
- A company acts at most once in the rest time of the signal, 7 days unless changed, and a signal acts at most 50 times a day unless changed. Everything else is shown as held back, with the reason, and starts nothing.
- Signals are kept for 365 days, also after the website was removed.
- A job post costs 0.1 credits and a round 1, paid only when the signal arrives. Each paid signal has a limit of credits a month, 10 unless changed. The other signals cost no credits.
- A signal for hiring or for rounds watches at most 1,000 companies of its list, and only those with a website address. The page says how many that are. New posts are looked for once a day, and rounds in the news once a week. A round counts only when a second source confirms it.
- The treg account pays $0.00175 for each job post it returns, also for those that start nothing, and nothing when there are none. For a company the job source does not know, the worker reads its careers page once a week and pays up to $0.002 only when it finds no jobs there itself. For rounds it pays $0.00014 for each company with news, once a week, twice for a company in an Arab country, and $0.04 for each story it asks the second source about, at most two times. `SIGNAL_DAILY_LIMIT_MICROS` limits all of these.

[Background work](docs/background-work.md) explains the rules in detail, and [Company lists and signals](docs/superpowers/specs/company-lists-and-signals-design.md) lists what has to work.

## Structure

| Path                        | Purpose                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `apps/web`                  | React, React Router, Mantine and Clerk web app                                            |
| `apps/api`                  | Fastify HTTP API that verifies Clerk sessions                                             |
| `apps/worker`               | Temporal worker process                                                                   |
| `packages/billing`          | Plans, credits and invoices through Stripe, emails, and a fake Stripe for tests           |
| `packages/connections`      | Sign-in, stored tokens and ad audiences at other platforms, and fake platforms for tests  |
| `packages/database`         | Postgres schema, migrations and queries                                                   |
| `packages/database-testing` | Throwaway Postgres databases for tests                                                    |
| `packages/enrichment`       | Waterfall domain logic, free of infrastructure                                            |
| `packages/workflows`        | Temporal client, workflows and activities. See [Background work](docs/background-work.md) |
| `packages/shared`           | Runtime helpers shared by services                                                        |
| `packages/ui`               | Design system: theme and components                                                       |
| `deploy`                    | Images, Compose file, scripts and backups for one server. See [Hosting](docs/hosting.md)  |
| `design`                    | Elyx design files, configured in `elyx.json`                                              |

## Checks

`pnpm verify` builds every package, then checks formatting, lint and types, runs unit, Postgres and Temporal tests, and last the Playwright tests with WCAG 2.2 AA checks. Lint needs about 6 GB of memory. CI runs the same checks in parallel jobs on every pull request, and `main` only accepts pull requests for which the last job, `verify`, passes. CI signs in with the repository's Clerk keys. GitHub does not give them to pull requests from forks, so the browser tests of those fail until a maintainer pushes the branch to this repository.

CodeQL scans the code and the workflows for security problems on every pull request, on `main` and every Monday. Results appear in the repository's Security tab.

Tests with a time limit are named `*.speed.test.ts`. They run alone after the others, and still need a computer that is not busy with something else.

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
