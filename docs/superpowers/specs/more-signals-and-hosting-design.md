# More signals, two integrations and hosting

Status: approved and built on 2026-12-29. Everything was tested against stand-ins for Calendly, HubSpot and the data sources, and on a developer's computer, never with real accounts or on a real server. [go-live.md](../../go-live.md) lists what has to be tried there. It continues [company-lists-and-signals-design.md](company-lists-and-signals-design.md). Words are explained in [glossary.md](../../glossary.md).

## Intent

A marketer learns that a company in their lists is hiring, raised money or booked a meeting, and the next step starts by itself. Customers they already have are left alone. The owner can put all of it on one server and get the data back when that server is lost.

Each criterion below passes or fails. There is no "mostly".

Not included, and not shown in the app: G2, news, job changes, signals that come in through a webhook, Salesforce, Teams, Intercom, and open deals in HubSpot. G2 is built when a customer who pays G2 for Buyer Intent asks for it.

## Story 1: pay for a signal only when it arrives

- [x] A job post costs 1 credit and a funding round 10. Checking costs nothing, and neither does a signal that is held back.
- [x] Signals from Calendly, HubSpot and the website script cost no credits.
- [x] A signal that is found twice, by two workers or after a restart, is saved and charged once. Saving and charging happen in one transaction.
- [x] Each paid signal has a limit of credits a month, 100 unless changed. At the limit it stops, says so in the list of signals, and goes on when the month changes or the limit is raised.
- [x] Without credits left in the workspace, checks stop and the page says why. They go on after credits were added.
- [x] The preview shows the price of one signal and the limit before the signal is switched on.
- [x] The usage page names credits spent on signals, on company lists and on people from search separately.
- [x] The server has its own limit for what all checks together may spend at the data sources in a day. Reaching it stops checks and is written to the log.

## Story 2: hiring

- [x] The marketer chooses a list and up to 20 job titles or words. The signal counts posts published after it was switched on, never older ones.
- [x] A job in several places makes one signal. So does the same job on several job boards, when company, title and week are the same.
- [x] A post is matched to a company by its website address, never by name alone.
- [x] Companies are checked once a day. A company without a website address is counted on the page as not watched.
- [x] A check that failed is repeated for the same period, so that no post is skipped. The one exception: when an answer was paid for three times and could not be read, the posts of those companies are left out for that period, and the log says so.
- [x] The signal shows the title, the place, the date and a link to the post.
- [x] A company the job source does not know is looked up on its own careers page once a week. A new title there counts from the second look on. When the page was rebuilt or moved, the look starts over and counts nothing.

## Story 3: funding

- [x] The marketer chooses a list and either any round or an amount in US dollars. A round without a known amount counts only for "any round".
- [x] News is searched once a week for each company, in English and, for companies in Arab countries, in Arabic.
- [x] News alone never makes a signal. A second source has to confirm the round for the same website address, with a date in the last 90 days.
- [x] Only news published after the signal was switched on counts. The second source is asked once for each story, and once more after 3 days if it did not know the round yet.
- [x] A round makes one signal for each workspace signal, however many articles report it.
- [x] The signal shows the round, the amount or "Amount not known", the date, the investors that are known, and a link to the article.

## Story 4: Calendly

- [x] An admin connects Calendly under Settings, Integrations. The page names what Swiftwing can read, and that it changes nothing there.
- [x] A booked meeting makes one signal with the lead and, for a work email, the company. A free mail address never becomes a company.
- [x] A meeting booked with a free mail address still makes a signal, with the person and without a company.
- [x] A cancelled meeting makes its own signal only where the marketer chose it.
- [x] A message without a valid signature, or older than 5 minutes, stores nothing.
- [x] When Calendly switched the messages off, Swiftwing switches them on again within an hour and reads the meetings that were missed.
- [x] Disconnecting removes the messages at Calendly, deletes the tokens, and switches off the signals that need them.

## Story 5: read HubSpot

- [x] "Leave out customers in HubSpot" holds a signal back when the person or the company has the lifecycle stage Customer.
- [x] A workflow can ask "Is in HubSpot already", by email for a person and by website address for a company.
- [x] When HubSpot does not answer, the step waits and tries again. It never treats the person as unknown.
- [x] A connection from before this change keeps sending contacts. The new choices ask the admin to sign in once more.
- [x] Reading never changes anything in HubSpot.

## Story 6: run it on one server

- [x] One command starts the web app, the API, the worker, Postgres 18, Temporal and the HTTPS proxy from built images. Only ports 80 and 443 are open to the internet.
- [x] Migrations run before the new version starts. When they fail, the old version stays up.
- [x] A health check fails when Postgres or Temporal can't be reached. A version that is not healthy after 2 minutes is replaced by the one before it.
- [x] A backup of all databases is made every hour, encrypted, and stored off the server: 24 hourly and 30 daily ones are kept. A failed backup sends an email.
- [x] A restore into an empty server was done on this Mac, and lists, credits and running workflows were there afterwards.
- [x] No secret is in an image, in the repository or in a log. The key that encrypts connections is not stored next to the backups.
- [x] `docs/go-live.md` lists what only the owner can do: server, domain, Clerk production instance, Stripe plans, data budget, email account, terms and privacy pages, and a lawyer's view on Saudi data law.
- [x] Running it on a developer's computer works as before.

## Story 7: three things that are wrong today

- [x] A run that was paused by a problem on our side goes on by itself once the problem is gone, as the page already says.
- [x] Only admins can disconnect Slack, HubSpot and ad accounts or put another account in their place. The API refuses it for members too. Every member can still connect one.
- [x] Credits spent on company lists are no longer called "New people from search".

## For every story

- [x] Tests are written first, `pnpm verify` passes, and the test for separate workspaces covers every new route.
- [x] Every new page passes the automatic WCAG 2.2 AA checks on a computer and a phone, and does not scroll sideways at 390 pixels.
- [x] Pages follow the designs in `design/`, which come into this branch without the invented customers, quotes and awards.
- [x] No test calls a real data source or a real account.

## How it is built

**Paid checks.** A daily or weekly job claims companies that are due, the way `check-websites.ts` does. It asks a source, saves the answer with `recordHit`, charges in the same transaction, and lets the existing workflows take over. Before a check it reserves nothing. It only checks that credits are left.

**Sources.** `packages/enrichment` gets one function for job posts, one for news and one for rounds. Each hides which provider answers, so a provider can be replaced without changing a signal.

| Signal        | First source, through treg        | Price for us                             | We get, at $0.0100 to $0.0196 a credit |
| ------------- | --------------------------------- | ---------------------------------------- | -------------------------------------- |
| Job post      | Hirebase, by website address      | $0.00175 a new post, empty is free       | $0.010 to $0.020                       |
| Careers page  | Firecrawl                         | from $0.001 a page                       | nothing, unless a post is found        |
| News search   | Google News                       | $0.00014 an answer                       | nothing                                |
| Funding round | PredictLeads, after matching news | $0.04 a question, also without an answer | $0.10 to $0.20                         |

Watching 1,000 companies for funding costs us about $0.61 a month, twice that with Arabic. Careers pages are the expensive part: 1,000 pages a week are at least $4.30 a month. A signal therefore watches at most 1,000 companies.

**What the test showed.** On 2026-12-29 we asked for 240 companies in the Gulf, 236 of which have a working website address.

| Known by website address | Hirebase | JobsPipe | One of the two |
| ------------------------ | -------- | -------- | -------------- |
| All 236                  | 52%      | 49%      | 60%            |
| 39 large                 | 77%      | 67%      | 82%            |
| 120 startups             | 49%      | 55%      | 62%            |
| 38 medium                | 50%      | 34%      | 50%            |
| 39 shops                 | 38%      | 28%      | 41%            |

- Hirebase comes first: it takes website addresses directly, up to 100 at once. JobsPipe adds 8 points but needs a name search first, so it waits.
- 20 of 20 posts belonged to the right company. An empty list of addresses matches all 9.6 million posts, so an empty list is never sent.
- Three of the startups raised money in the last 90 days: Tamara, Sarwa and Ziina. News found all three. Aviato, which the first plan used as second source, had none of them. PredictLeads and Fundable each had Sarwa and Ziina on the day of the news, and missed Tamara's loan.
- News alone is noisy for names that are also words, such as Rain or Nana. That is why the second source stays necessary.
- PredictLeads is the second source: $0.04 for each question, also when it finds nothing, so it is asked only after a matching headline.

**HubSpot's app.** HubSpot no longer allows new apps of the old kind. The README explains the new kind. HubSpot's documentation limits it to 25 accounts until HubSpot lists it, and to 10 when it is distributed privately.

## Order

1. Story 7, and credits for signals.
2. Hiring, then funding.
3. Calendly, then HubSpot.
4. Hosting, which depends on none of the above and is built beside it.

The branch started from `feat/signals-and-stores`, which is in `main` since then.
