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
- Each chosen tool is a search of its own, and `list_builds.sources` holds how far each one was read. They are read in turn, so a list of Salla and Zid stores holds both. The size of a page is set when the build starts and never changes, because the source refuses to go on with another one.
- Found companies wait in `list_builds.pending` until their website was checked, so a restarted worker goes on where it stopped and pays for no page of results twice.
- `createSitePace` gives out turns from Postgres. All websites on one platform, or else on one address, share a turn every `STORE_PACE_SECONDS`, over all workers, lists and the weekly checks of signals. An answer that asks to slow down pauses the platform for as long as it says, or for 3 minutes and then twice as long each time, up to an hour. Twenty good answers in a row reset that.
- A store that guards itself with a challenge (`403` and `cf-mitigated`) counts as blocked and does not hold up its neighbours. Three such answers in a row, or one right after a pause, count as a refusal of the whole platform.
- A company whose platform asked to slow down is tried again. It is never added without a check because of that. After three refusals of its own, or a day in which the platform only refuses, it is reported as not checked.
- `shareSiteChecks` uses a check again for 7 days, and one of a blocked website for a day. A page that broke off is read again.
- `checkSite` in `packages/connections` reads websites. It refuses private addresses, respects `robots.txt` and names itself as `SwiftwingBot` with `APP_URL`. In sample mode it makes up its answers and no request leaves the machine.

## Ad audiences and connected accounts

The queue `audiences` runs four workflows: `audienceSync` sends the changes of a list to one platform, `audienceResult` asks how many people were matched, `audienceRemove` deletes the audience at the platform, and `connectionClose` signs an account out. Each works on one record and gets only its ID.

- A sync compares the leads with the people sent before, and sends only the difference in batches. It saves who is about to be added before each request and the result after it, so a sync that was cut off continues where it stopped.
- A plan is checked again before each batch that adds people. When somebody asked not to be contacted, or the countries of the company, a tick or the ways to match changed, or the plan is older than 15 minutes, the sync plans again first. Only the newest try of planning can write.
- When a platform does not take somebody out, they stay on record with what was sent. The history of a running audience says how many, and the next sync tries again. A removal run leaves no line in the history: the page of the audience gives the reason and the number. When the platform refused the whole request, the run is tried again every hour, and when it refused single people, the next day.
- The people to send are chosen in Postgres. Sample data, people without a matching detail and people who asked not to be contacted are left out.
- People who may not be sent any more are also taken out of a paused audience, and of one whose list was deleted. This removal run chooses people with the same rules as a sync, as if nobody was confirmed: it never adds, and somebody stays only while every detail that was sent may still be sent. It starts within a minute after a new entry in do not contact, and otherwise once a day. An audience that the platform would not delete, for example because an ad uses it, gets the same runs. After a list was deleted its leads still count for 30 days, then everybody from it leaves. For a deleted live search the leads it was made from are read, so a deleted date, lead or email there counts too. After a run the page counts who is left.
- While a platform is signed out, the same planning runs without calling it, so the page of the audience knows how many people still have to leave. It runs once a day, and at most every 15 minutes when the list changed. After the next sign-in they are taken out before anybody is added.
- Call platforms only through `withAccessToken` from `packages/connections`. It opens the stored token and refreshes it once, however many callers need it. A token never reaches the Temporal history or a log.
- `saveConnection` decides under its lock whether an account replaces another one. The API lets only admins do that, so a member who finishes a sign-in late cannot swap the account either.
- Jobs that run every minute pick up lost signals, changed lists, daily checks and sign-ins that ended. Daily jobs delete old records and encrypt secrets again after a change of the key, also the signing keys for Calendly.

## Workflows that people build

The queue `automations` runs four Temporal workflows: `automationDispatcher` looks for work, `automationEnrollment` takes one lead through its steps, `automationDigest` gathers leads for one Slack message, and `automationTest` rehearses a workflow with one lead. In code they are called automations, to keep them apart from the workflows of Temporal.

Postgres decides everything. Temporal only decides when to look again, so a lost or repeated signal does no harm, and its history holds only IDs.

- There is one dispatcher. It looks every 10 seconds, every 2 seconds while leads are being looked up, and at once after a signal. Several can run at the same time without starting a lead twice.
- An event is delivered in one transaction together with the leads it starts. After 10 failed attempts it is given up, with an error in the log.
- Workflows can start each other. The depth is counted from event to event, and stops at 5.
- A lead finishes the version it started with. Saving a workflow adds a version and never changes an old one.
- Before something is sent, the send is saved under its own ID. After a crash, a HubSpot contact or a webhook is sent again under the same ID. A Slack message is not, because Slack cannot recognize repeats. That lead fails instead, and a person decides.
- A send without an answer is repeated for 24 hours.
- An If / else step can ask whether HubSpot has the lead already. It takes the same way as a send: the question is saved, asked outside of any transaction, and its answer is saved with the branch the lead takes. Without an answer it is asked again for 24 hours, and then the lead stops at this step. It never goes on as if HubSpot did not know the lead. When HubSpot is not connected, signed out or may not read companies, the lead stops at once and says why.
- HubSpot is asked by work email, or by website address when a lead has no email. Without both, or with a website at a public mail provider, the answer is no. Sample data is never asked.
- Sample data and people who asked not to be contacted are held back right before sending. The leads still go on to the next step.
- `automationTest` pays for real lookups and reads from HubSpot, but has no activity that could send or change anything. It waits up to 5 minutes for HubSpot.

## Signals

A signal watches for one thing, such as a company that views the pricing page, and starts a workflow when it happens. The area `signals` runs ten jobs every minute, and cleans up once a day. Four of them run only with a data source: `checkJobPosts` and `checkCareersPages` are explained under [Hiring](#hiring), `checkFundingNews` and `confirmFunding` under [Funding](#funding).

- `recordVisits` turns finished visits into signals. A visit is finished after 5 quiet minutes, or after 30 minutes at most. Storing a visit never waits for this job.
- `checkWebsites` reads the home pages of the companies in watched lists, each at most once every 7 days, 5 at a time and in the shared pace of the platform. The first check of a website only sets the starting point. A tool counts as gone after two checks without it, at least 2 days apart, and a page that could not be read, broke off or asked to slow down never counts.
- When more than 30% of the checked websites that used a tool seem to lose it in one round, and at least 3 of them, the job assumes that the check is wrong. It starts nothing and logs an error.
- `leaveOutCustomers` asks HubSpot about signals that [leave out customers](#customers-in-hubspot).
- `recordMeetings`, `keepCalendly` and `readMissedMeetings` look after [meetings in Calendly](#meetings-in-calendly).
- `recordHit` is the only way to save that a signal happened. It locks the signal, then the list, and saves the lead, the signal and the event together. Running a job again, or in two workers at once, changes nothing.
- A company that is held back is saved with the reason, and starts nothing.
- What happened after a signal is always read from its workflow, never copied. Marking a signal as wrong cancels the steps that have not run yet. Lookups that already ran stay paid.
- Signals that happened are deleted after 365 days, website checks nobody watches after 30, and changes of tools after 90. Careers pages nobody watches are deleted 30 days after they were due, and job titles 90 days after they were last seen. Companies that nobody watches for rounds are deleted 30 days after their next search was due, with their news and rounds. All news and rounds are deleted after 120 days.

### Meetings in Calendly

Calendly sends a message to `POST /webhooks/calendly/<subscription>` on the web app when somebody books or cancels a meeting. The web app passes the untouched body on to the API. The API checks it, saves it and answers. It never does the work itself.

- `calendly_subscriptions` has one row for each connected account: the ID that is part of the address, the signing key of this account, encrypted like the tokens, and until when we are sure to have heard everything. The connection of this row decides which workspace a message belongs to. Nothing in the message does.
- A message needs a signature over the raw body that is at most 5 minutes old, or it stores nothing. A larger body than 256 KB is refused. An address that is not used any more answers `410`, and Calendly then forgets it.
- `calendly_messages` keeps each booking and each cancellation once, however often Calendly repeats it. It holds the email, the name, the kind of meeting and when it starts, never the answers to the booking form, a phone number or a place. These details are deleted as soon as `recordMeetings` has read them. Only a move keeps its new start time. What is left recognizes repeats and moves, and goes after 60 days with `purgeMeetingMessages`.
- `recordMeetings` turns waiting messages into signals through `recordHit`. A meeting that is moved arrives as a cancellation and a booking. The cancellation counts as nothing, and the booking changes the start time of the earlier signal. Messages can arrive in any order, so a booking always follows its moves up to the last one.
- A booking and a cancellation rest apart from each other. A cancellation starts something although its booking was acted on a day before.
- An email at a public provider, such as Gmail, never becomes a company. Only a signal of the kind `meeting` may have no company, and it then rests, repeats and is left out by the email of the person. Steps that need a company, such as finding a phone, are skipped for it as they are for any lead without one.
- `keepCalendly` makes the subscription after an account was connected, and looks at each one every 30 minutes. Calendly switches a subscription off after 24 hours of failures. The job then makes a new one, with a new address and a new key, and marks since when meetings may be missing. It tries again after 5 minutes when Calendly does not answer.
- `readMissedMeetings` reads those meetings from Calendly, 20 for each account in a minute and at most 30 days back, and saves them like messages. Meetings that were already heard change nothing.
- When an owner or an admin of the organization at Calendly connects it, Swiftwing hears of the meetings of the whole organization. When anybody else does, it hears of their own meetings only.
- Whatever locks both an account and its subscription or messages locks the row in `connections` first.
- `connectionClose` removes the subscription at Calendly before it deletes the tokens. Disconnecting switches off the signals that need Calendly at once.

### Customers in HubSpot

`recordHit` runs in a transaction and holds locks, so it never calls HubSpot. A signal that leaves out customers is saved as held back with the reason `waiting_for_hubspot`, and starts nothing yet. It costs nothing while it waits, and `recordHit` counts it neither for the rest of a company nor for a limit, because the answer decides about these.

A check that costs us money does count it. `readSignalRoom` takes the waiting signals from the room of the day and the month, and lets their companies rest. `listCheckableSignals` leaves out a signal whose waiting ones need all the credits it has left. Otherwise a signal would never be full while HubSpot is away, and buy the same amount again every day. What such a full signal does not ask about is not read later, as on any full day.

- `leaveOutCustomers` reads the waiting signals without a lock, 100 for each workspace in a round, the longest waiting first. It asks HubSpot, and then decides each one in its own transaction. A customer is held back with the reason `customer`. Everybody else goes through the remaining rules, is paid for and starts its actions.
- When HubSpot does not answer, or asks to slow down, the signals stay where they are, and the next round asks again. One account that does not answer does not hold up the others.
- When HubSpot refuses a question, the job asks again in halves until it knows which signal is refused. That one is asked about again after an hour, by `ask_again_at`, and holds up nobody else.
- When a signal has waited for more than an hour although HubSpot is connected, the page of tracked signals says so, with how many wait and what to do.
- A signal that is marked as wrong while it waits stops waiting. It adds nobody, starts nothing and costs nothing.
- What waits in a deleted workspace stays as it is, and goes on after the workspace was restored.
- While HubSpot is disconnected, signed out or may not read companies, nothing is asked and nothing is started. The page of tracked signals says how many wait and what to do. They go on by themselves after that.
- Switching a signal off drops what waits for it, also when it is on again a moment later. So does a change of what it looks for, because `recordHit` would refuse the same moment as too early. When its choice is turned off, the waiting ones go on without a question, also while HubSpot refuses everything. Whatever still waits after 365 days is deleted like every other signal.
- The people are read by email, 100 at once, together with their companies. Companies are searched by domain. HubSpot allows five searches a second for each account, so there are about 100 domains in a search and a pause of 250 ms between two. A public mail provider never stands for a company.

### What a signal costs

A job post costs 1 credit and a funding round 10. All other signals cost nothing. The prices are in `signalPriceMicros` in `packages/shared/src/tracked-signal.ts`, and `shownSignalKinds` beside them lists the kinds in the order the app shows them. The API and the web app read both. When you add a kind, give it its fields in `KindFields` in `apps/web/app/signals/counts-when.tsx`. The words for its pages are in `signalKindPlaces` in `describe-signals.ts` beside it.

- `recordHit` charges in the transaction that saves the signal, and writes the price beside it. Checking costs nothing. A signal that is found again, or held back, costs nothing.
- Each paid signal has a limit of credits a month, 100 unless changed. The months are those of the credits, in UTC. Without room under this limit, or without credits in the workspace, the signal is held back as `monthly_limit` or `no_credits`.
- `listCheckableSignals` answers which signals of a kind may be checked now: switched on, room under the limit, credits left or no limit on them, and the list not deleted. Signals that wait for HubSpot count as if they were paid. Ask it before every check. It locks and reserves nothing, so `recordHit` decides again. A signal goes on by itself when the month changes, the limit is raised or credits are added.
- The price stays paid when somebody marks the signal as wrong, and when the signal is deleted.
- `credit_months` counts what was spent on company lists and on signals apart from people from search. Migration 0018 moved what lists of companies had cost before out of the people. Lists that were already gone could not be moved and still count as people.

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
- The source gives the times of its posts without a time zone. We take them as UTC, as we ask for them in UTC. That is an assumption, because the answers name no zone.
- One question names 1 to 100 companies. A question without companies matches every post there is, so `describeJobSearch` refuses it with an error before anything is sent.
- Titles and words are asked in quotes, so the provider never loosens them. If it says that it did anyway, nothing of the answer counts. Our own check of the company, the date and the words decides, and only whole words count.
- "Title or text" takes two questions, because the search in the text leaves out the title. A post that both find makes one signal.
- The key of a signal is the company, the title and the week, starting on Monday. So a job in several places or on several boards counts once.
- A page is as large as the room that is left, plus one post, and at most 100. Its highest price is reserved first.
- After each page the place is saved. A check that failed for free goes on there after 10 minutes, for the same period. At our own limit of the day it goes on the next day.
- A page we paid for but could not read is asked again after 10 minutes with half as many posts, at most three times in all. Its size counts as posts that were read.

Some posts are never read. This is on purpose, and these are the cases:

- The signal has no more room today or this month. Nothing more is asked, and the rest of the period is dropped. The first post without room is saved as held back, with its reason, when it was on the last page. Reading it later would cost money for posts that are old by then, and fill the room of the next day too. Companies that come later in the list miss their turn on such a day.
- A page could not be read three times in a row. The rest of the period is left out for the companies of that question, and the log says "The job posts of some companies could not be read".
- One post could not be saved, also at the second attempt. The log says "A job post could not be saved".
- 1,000 posts were paid for one signal in one period, for example because one company published the same title in hundreds of places. The log then says "A signal matches too many job posts".
- A company rests or is left out. The source is not asked about it, so its posts are not listed as held back.
- The signal could not be checked for more than a day, because it was at its limit, without credits, or the worker was off. Then only the last 7 days are read.

`checkCareersPages` helps with companies the source does not know.

- The source says for free whether it has posts of a company. Swiftwing asks once, and again after 30 days. A company it knows is never looked up on its own website.
- For the others, `createCareersReader` in `packages/connections` finds the careers page from the home page once a week. It follows `robots.txt` for each address, also for one it is sent to, and uses the address safety and the pace of the website checks. An address outside the company's own domain is read only on a known job board. The company's own page comes first. A job board that the home page links to is read when there are no jobs on it. The websites of the vendors themselves, such as `www.bamboohr.com`, are never taken for a job board.
- Only links that lead to a job count: a job on a known job board, or an address below the careers page. Headings and plain text never do.
- Firecrawl reads the page only when we found no jobs on it, for at most $0.002. When the page is not there for Firecrawl either, or its answer was paid but cannot be read, it is asked again after a week.
- `careers_pages` and `careers_posts` hold the result once for all workspaces. They hold only what the page shows everybody.
- The first look only sets the starting point. A title counts once, when it is new since the look before, and only for signals that were on at that look. Its date is the day it was first seen, and the page gives no place.
- A look is a new starting point when the last good one is more than 30 days old. The same goes when no title is left and at least 3 are gone, or when more than 3 are new and an earlier title is gone or the page has another address, because then the website was probably rebuilt. On the same page, any number of titles count after a look without jobs.
- Only the title is compared, also for a signal that looks in the text. The form says so.

### Funding

`checkFundingNews` looks for headlines, and `confirmFunding` asks a second source whether they are true. News alone never makes a signal. `funding-source-activities.ts` asks both sources through treg: Google News through Crawl4AI, and the financing events of PredictLeads.

- `funding_companies`, `funding_stories` and `funding_rounds` hold everything once for all workspaces. Each company is searched once a week, however many signals watch it.
- The search uses up to five names from the lists of the watching workspaces, and always the first part of the website address. The usual name of each workspace comes before all others. Of a name such as "Tamara | تمارا" both are used, and legal forms such as LLC or FZ-LLC are left out. It asks the English news, and then the Arabic news when the company is in an Arab country by its lists or its address.
- The first search looks back 30 days, so that an old round is known as old. A later one looks back 8 days, or longer after a pause, and at most 30.
- `isFundingHeadline` in `packages/shared` decides whether a headline says that this company raised money. It is strict on purpose. A company that invests in another, a fund, a rumour or a company with a similar name does not count.
- Articles within 30 days that name about the same amount, or none, are one story. Another amount is another story.
- `confirmFunding` asks the second source once for a story, and once more after 3 days when it does not know the round yet. It then gives up. A question that failed for free is repeated after an hour.
- It does not ask when no signal could take the round, because every signal that watches the company was switched on after the news, wants a larger amount, is at a limit, or lets the company rest. It looks again the next day, until the news is 30 days old.
- `confirmRound` accepts a round only for the same website address, with a date in the last 90 days that fits the news: at most 30 days before the first article and 14 days after it. When both amounts are known, they may differ by at most 10%. A round without a date counts only when the source found it on the day of the news or later and the amount is the same. It gets the date of the news.
- One round makes one signal for each tracked signal, also when two stories tell of it. The key is the company and the ID of the round at the source. The time of the signal is that of the first article about the round, so news from before the signal was switched on never counts. An earlier story of the last 30 days belongs to the round too, unless it names another amount or led to another round.
- The article people can open is the first one of the second source that names the company in its address. Without one it is the article we found in the news.
- Amounts in the Gulf currencies and the Jordanian dinar are converted at their fixed rates. An amount in any other currency is treated as not known in the headline. The amount people see always comes from the second source, in US dollars. A signal "from an amount up" leaves out rounds without a known amount.
- A search in the news costs us $0.00014 when it finds anything, and nothing otherwise. A question to the second source costs $0.04, also when it knows nothing. Both count against `SIGNAL_DAILY_LIMIT_MICROS`, and at the limit both go on the next day. The customer pays only the 10 credits of a signal that arrives.
- In the sample mode, each sample company raises money about every 200 days.
