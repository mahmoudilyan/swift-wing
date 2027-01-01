# Country rules for ad audiences: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An audience reaches only the people it may reach, and the marketer sees how many are left out and why.

**Architecture:** One table and one decision live in `packages/shared`. `packages/connections` groups leads that are the same person, asks the decision, and prepares the details for each platform. The form and the daily sync both call that, so their numbers agree. Where a detail came from, and when a person agreed, is stored with the lead.

**Tech stack:** Postgres 18, Drizzle, Temporal, Fastify, React Router, Mantine, `libphonenumber-js`, Vitest, Playwright. No new dependency.

**Spec:** [ad-audience-country-rules-design.md](../specs/ad-audience-country-rules-design.md), stories 1 to 6 and 8. Story 7 waits for a source that allows ads and for a US lawyer.

## Decisions this plan adds

The code raised questions the design leaves open. Approving the plan approves these answers.

1. **A country that Swiftwing found or guessed can't loosen the rule.** The store search guesses the country from a phone or a website and writes it into the country field. Such a country can only make the rule stricter.
2. **An import can add dates to leads that are already in the list.** Today it leaves those lines out, so nobody could add dates to an existing list. Only the date and the answer are written, and only when the lead has no date or an older one. A date that somebody deleted in the list comes back only with a later date, because the person may have withdrawn.
3. **When two leads are one person, only a lead that may be sent itself gives the details.** Two people who share an office phone count as one. If only one of them agreed, the other one's email is not sent.
4. **A paused audience, or one whose list was deleted, keeps only people who may still be sent.** Everybody else is taken out within a day, also a lead that was deleted from the list or whose email changed. After a list was deleted its leads still count for 30 days, then everybody from it is taken out.
5. **Typing an email or phone by hand that Swiftwing found earlier keeps it "found"**, as for an import. A form of the customer or a booked Calendly meeting ends it. A call of our website script by the customer's own code does not. Forms give us only an email, so a found phone stays found.
6. **Anybody in the workspace can give the first answer about the company's countries.** Changing it later needs an admin.
7. **"Find emails first" goes away on the ads pages.** It sells searches whose results can't be sent before Story 7. Finding emails in lists stays.
8. **Google gets the agreement for each person in one request**, not in separate requests as the design says. Google's documentation allows both, and one request is simpler.
9. **A typed date that can be read in two ways is refused** with an example. Only the import can ask how to read it.
10. **Somebody who was sent before and only misses your confirmation stays as they are.** Nothing new is sent for them. They are taken out when a detail that was sent may no longer be sent.

## Global constraints

- kebab-case names, no comments, complexity of at most 10, files of at most 600 lines, no type assertions except `as const`, no skipped tests, `type` instead of `interface`.
- Tests first. Database tests run against a real Postgres. No test calls a real ad account.
- SQL only in `packages/database`. A new Postgres enum value is not used in the migration that adds it.
- Migrations are made with `pnpm --filter @swift-wing/database run generate`. Take the next free number when you build. The last one on `main` was `0023`. Add and drop columns of one table in two runs, because one run asks a question that needs a terminal.
- No name, email or phone in Temporal history, heartbeats or results of activities.
- A new table is filled in `packages/database/tests/purge-workspace.test.ts`. A new or changed route is in `apps/api/tests/route-cases.ts`.
- treg is never named to customers.
- Counting 50,000 leads takes under 2 seconds in a workspace with 100,000 found emails and phones.
- New and changed pages pass the WCAG 2.2 AA checks, and do not scroll sideways at 390 and 320 pixels.

## Review focus

- A lead with the country United States and the phone `00966500000101` or `966500000101`: needs a date. Today neither can be read, so nothing points to Saudi Arabia. _(Tasks 2 and 3)_
- A planning step crashes, and a person loses the date before it starts again: that person is taken out. _(Task 8)_
- Two colleagues share a phone and one is on do not contact: the other one's email is sent, the phone is not. _(Tasks 6 and 7)_
- A date in the Islamic calendar such as `1447-09-15`: refused, not read as the year 1447. _(Task 5)_
- A file with dates is imported into a list that already has the people: the dates arrive. _(Task 10)_

## Before task 1

- [ ] The owner approved this plan, and the stories are in Linear or the owner agreed to start without them.
- [ ] Merge `origin/main` into `feat/audience-country-rules`, which is 12 commits behind. `pnpm verify` passes before anything changes.

| Pull request                      | Tasks    | Goes into                     |
| --------------------------------- | -------- | ----------------------------- |
| 1. Google is told the truth       | 1        | `main`, on its own            |
| 2. Leave people out               | 2 to 9   | `feat/audience-country-rules` |
| 3. Record who agreed, and where   | 10 to 13 | `feat/audience-country-rules` |
| 4. Say how many, and what instead | 14 to 16 | `feat/audience-country-rules` |

`feat/audience-country-rules` goes into `main` only when all four are finished.

A server that already runs an older version has to stop it before this release, and can't go back to it: see "A version that must not run next to the one before" in [hosting.md](../../hosting.md). The old version fills in found details without their origin, and it still writes `has_found_contacts`, which task 7 drops. All migrations of this branch run in one go while the old version would still be running, so a later migration can't repair what it writes.

## Part 1: Google is told the truth

### Task 1: No agreement is claimed for anybody

**Files:** `packages/connections/src/google-ads/requests.ts:231-261`, `packages/connections/src/testing/fake-google-ads.ts:59-65`, `packages/connections/src/platform-requests.test.ts:190-213`

- [ ] Test first: an addition has no `consent` in the request or for a person, and still has `customerMatchTermsOfServiceStatus: 'ACCEPTED'`. The fake accepts people without `consent`, and refuses any value except `CONSENT_GRANTED`.
- [ ] Remove `consent` from the request. The terms stay, because the customer ticks that they accept Google's policy.
- [ ] `pnpm vitest run --project node packages/connections` passes. Commit.

By Google's documentation a request without consent is accepted, and people in Europe are then not used. This was read, not tried with a real account.

## Part 2: leave people out (stories 1 and 2)

### Task 2: Room, and one way to read a phone

**Files:** `packages/database/src/index.ts`, new `packages/database/src/audience-exports.ts`, new `packages/shared/src/phone/read-phone.ts`, `packages/shared/package.json`, `packages/connections/src/match-keys.ts:39-47`, `packages/connections/src/website/read-phone-number.ts`

**Produces:** `readPhone(value: string, homeCountry?: string | null): { e164: string | null; country: string | null } | undefined`, imported from `@swift-wing/shared/phone`, so the website does not load the phone library.

- [ ] Move the audience exports out of `index.ts`, which has exactly 600 lines. Nothing else changes.
- [ ] Tests first: with the home country `US`, `+966 50 000 0101`, `00966500000101` and `966500000101` give `+966500000101` and `SA`. `+1 787 …` gives `PR`. A number with a readable calling code that is too short gives no number to send, but its country still reaches the rule in task 3. With the home country `BR`, `11987654321` is `+5511987654321`: the home country is tried first, and the calling code when that gives no valid number. `0500000101` with the home country `US` gives no number.
- [ ] `normalizePhone` and `readPhoneNumber` both use `readPhone`. Hashes of some phones change. No real account was ever connected, so nothing has to be sent again.
- [ ] `pnpm vitest run packages/connections packages/shared` and `pnpm check:lint` pass. Commit.

### Task 3: The table and the decision

**Files:** new `packages/shared/src/ad-country-rules.ts`, new `packages/shared/src/decide-ad-lead.ts`, `packages/shared/src/countries.ts:255-272`, and their tests

**Produces:**

```ts
type AdLevel = 'opt_out' | 'agreement' | 'closed';
type AdCountryRule = {
  name: string;
  countries: readonly string[];
  level: AdLevel;
  isOff: boolean;
  platforms: readonly AdPlatform[] | null;
  why: string;
  certainty: 'Our reading' | 'Our careful choice' | 'Not settled' | 'Not checked';
  sources: readonly { label: string; url: string }[];
  checkedOn: string;
};
const adCountryRules: readonly AdCountryRule[];
const leftOutReasons = [
  'do_not_contact',
  'closed',
  'no_agreement',
  'found_details',
  'not_confirmed',
  'no_details',
  'same_person',
] as const;
type LeadCountries = {
  lead: string | null;
  isLeadFound: boolean;
  hints: readonly string[];
};
function findAdLevel(request: {
  platform: AdPlatform;
  people: readonly LeadCountries[];
  companyCountries: readonly string[];
  rules?: readonly AdCountryRule[];
}): { level: AdLevel; country: string | null };
function decideAdLead(request: {
  platform: AdPlatform;
  level: AdLevel;
  match: AudienceMatch;
  lead: AdLead;
  confirmed: Confirmed;
}): { ways: AudienceMatch } | { reason: LeftOutReason };
```

`AdLead` says for name, email and phone whether the lead has it, whether it was found and whether it is blocked, and holds `isOptedOut` and `agreement: { on: string; how: string } | null`. `Confirmed` is `'assumed'` for the form, or `{ answers: ReadonlySet<string>; hasUsNotice: boolean }` for the sync.

- [ ] Fill the table from "The rule" in the design, with its words, certainty and sources. `isOff: true` counts as closed. Saudi Arabia is `agreement`, `isOff: true`, `platforms: ['meta']`. A country without a row is `agreement` and "We have not read the law".
- [ ] Tests first, one for each line:
  - The strictest of the person's countries, the hints and the company's countries wins. A United States lead with a company in the United States is `opt_out`, and with one in Saudi Arabia `closed`.
  - Saudi Arabia is closed for all platforms. With a table where it is on, a date opens Meta only.
  - A hint (phone, website ending) or a found country makes the level stricter, never looser. An empty or unreadable country is `agreement`, also with a US phone. A `.eu` website counts as the European Union.
  - At `agreement`, a date without an answer does not count, a found detail is never sent, and LinkedIn gets the email only. At `opt_out`, a found detail is not sent either until Story 7.
  - Reasons come in the order of `leftOutReasons`, and each country has exactly one rule.
  - `KSA`, `K.S.A.`, `Kingdom of Saudi Arabia`, `السعودية`, `UAE`, `الإمارات` and the Arabic names of the other 16 countries in `find-country-hint.ts` are read as their country.
- [ ] `pnpm vitest run --project node packages/shared` passes. Commit.

### Task 4: Store where a detail came from

**Files:** `packages/database/src/schema/{sheet,lead}.ts`, a new migration, and in `packages/database/src/queries/`: `append-rows.ts`, `list-builds.ts`, `company-builds.ts`, `cells.ts`, `move-lead.ts`, `find-live-changes.ts`, `live-lists.ts`, `purge-lists.ts`, `leads.ts`. Also `packages/workflows/src/companies/judge-company.ts` and `packages/shared/src/company-search.ts:109`

**Produces:** `sheet_rows.origins jsonb not null default '{}'`, from column key to source, for name, email, phone and country. No entry means the customer's own. `leads.origins jsonb`, from lead field to source. `has_found_contacts` stays until task 7, because the slow search still reads it. Sources are the id of the lookup, `people_search`, `store_website` or `store_catalog`.

| Who writes                  | What happens to the origin                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ |
| People search               | Name and country are `people_search`                                                                         |
| Store search                | Email and phone say `store_website` or `store_catalog`. `CheckedCompany` has to keep which. Country is found |
| Paid lookup, website column | The id of the lookup, also when the text stays the same                                                      |
| Typed edit                  | Removed when the text changes, kept when it does not                                                         |
| Workflow copy, saved search | Copied with the value. A changed origin alone also updates the copy                                          |
| Emptying after 30 days      | Emptied with the value                                                                                       |

- [ ] Tests first, in new files because `cells.test.ts` and `company-builds.test.ts` are almost full: one for each row of the table, and a changed origin alone lands in `lead_changes`.
- [ ] The migration replaces the function `track_sheet_rows_update`, which ignores new columns today. It fills old origins from `enriched_cells.value_run_id`, from `has_found_contacts`, from accepted `lookups` and `email_checks` with the same text, and from people searches. What can't be told apart counts as found. At the end it queues all leads for indexing.
- [ ] Test the migration over old data as in `packages/database/tests/upgrade.test.ts`.
- [ ] `pnpm vitest run --project database packages/database` passes. Commit.

### Task 5: Store the agreement and the company's countries

**Files:** `packages/shared/src/lead-fields.ts`, new `packages/shared/src/agreement-date.ts`, `packages/shared/src/{guess-columns,list-rules}.ts`, `packages/database/src/schema/{sheet,lead,workspace,audience}.ts`, `packages/database/src/queries/{leads,read-lead-values,find-live-changes,live-lists,lead-rules}.ts`, new `packages/database/src/queries/company-countries.ts`, a new migration

**Produces:**

- Lead fields `agreed_to_ads_on` ("Agreed to ads on") and `ads_agreement` ("How they agreed to ads"). Copies, exports, saved searches and workflows then carry both without more code.
- `readAgreementDate(value: string, options: { order: 'day_first' | 'month_first' | null; now: Date }): { on: string } | { problem: 'not_a_date' | 'two_ways' | 'future' }`
- Table `company_countries` (`id`, `workspace_id`, `countries text[]`, `given_by`, `given_by_name`, `given_at`). The newest row counts, the others are the history.
- `readCompanyCountries(database, workspaceId): Promise<string[] | null>` and `saveCompanyCountries(transaction, { workspaceId, countries, person, at })`, which also asks all audiences of the workspace for a new check.
- `sheet_rows.deleted_agreement_on date`, the date that somebody deleted from the lead by hand. Task 11 writes it and task 10 reads it.
- `audience_permissions.answers text[]` and the kinds `agreement` and `us_notice`. `google_first_party` stays. The old `ads_use` counts for nothing.

- [ ] Tests first:
  - Read: `2026-04-03`, `2026-04-03T22:10:00+03:00` as the day that is written, `13/04/2026`, `3 April 2026`, `٢٠٢٦/٠٤/٠٣`. `03/04/2026` has the problem `two_ways` without an order.
  - Refused: `yes`, `true`, an empty text, `31/02/2026`, `03/04/26`, `1447-09-15` and every year before 2000. A day is in the future only when it has started nowhere on earth.
  - A saved search from before the change gets both columns with its next update. Both values stay after a copy, an export and a new import.
  - No workflow step can write either field. The people search does not offer them.
- [ ] `pnpm vitest run packages/shared packages/database` passes. Commit.

### Task 6: Remember found contacts and blocked phones

**Files:** `packages/database/src/schema/lead.ts`, new `packages/database/src/queries/{found-contacts,blocked-phones}.ts`, `packages/database/src/queries/{do-not-contact,imports,cells,leads,signal-leads,signal-hits,audience-syncs}.ts`, a new migration

**Produces:** tables `found_contacts` (`workspace_id`, `kind` email or phone, `value`, `source`, `found_at`) and `do_not_contact_phones` (`workspace_id`, `entry_id`, `phone`, `created_at`), both with phones in international form. `markFoundContacts`, `findFoundContacts` and `forgetFoundContact` take a workspace and a list of values. A phone is never a key that decides who is the same person.

- [ ] Tests first:
  - An imported or typed email or phone that Swiftwing found earlier in this workspace gets its source again, also with a date. Another workspace notices nothing.
  - `form_sent` with the source `form`, and a booked Calendly meeting, remove an email from `found_contacts` and its origin from all leads with it. The source `script` does not.
  - Each of the three ways onto do not contact stores the phone. Colleagues with one phone stay two people.
  - A phone added to an old entry counts as something new for `readOptOutMark` and `hasNewOptOuts`.
  - An entry from before the change gets its phone while its lead exists.
  - Importing 50,000 rows stays under the 30 seconds of the existing test.
- [ ] `found_contacts` is filled where a detail is written. For the past, the migration takes all emails from `email_checks` and accepted `lookups`, and all phones there that start with `+`. Other old phones are added in `indexRows`, because Postgres can't bring them into the international form.
- [ ] `pnpm vitest run --project database packages/database` passes. Commit.

### Task 7: Choose the people once, for the form and the sync

**Files:** new `packages/connections/src/choose-people.ts`, which replaces `count-matches.ts` and the choice in `describe-lead.ts`. `packages/connections/src/{index,ad-platform,matching-rules,google-ads/create-google-ads,linkedin/create-linkedin,meta/create-meta,meta/requests,testing/fake-meta}.ts`, `packages/database/src/queries/{audience-leads,audience-view}.ts`, `packages/workflows/src/audiences/plan-audience.ts`, a migration that drops `has_found_contacts` (name it in the table of `docs/hosting.md`), `apps/api/src/audiences/estimate-audience.ts`, `packages/shared/src/audience-contract.ts`

**Produces:**

```ts
type LeftOutGroup = { country: string | null; reason: LeftOutReason; count: number };
function choosePeople(
  leads: readonly AudienceLead[],
  audience: {
    platform: AdPlatform;
    match: AudienceMatch;
    companyCountries: readonly string[];
    confirmed: Confirmed;
  },
): {
  people: MatchDetails[];
  unconfirmed: MatchDetails[];
  leadCount: number;
  leftOut: LeftOutGroup[];
};
```

`unconfirmed` holds the people who are left out only as "Needs your confirmation".

- [ ] Leads on do not contact are left out first. The others are one person when they share an email in Google's form or an international phone. Leads without an email are also one person when they share name and company. This also holds along a chain of leads.
- [ ] A person gets the strictest level of all their leads. Then `decideAdLead` is asked for each lead in the order of the list. The first lead that may be sent gives the details, the others are "Same person as another lead". When none may be sent, each lead keeps its own reason.
- [ ] `readAudienceLeads` returns the stored origins, the agreement, and whether the email or phone is blocked. `findsOwnDetails`, `acceptsFoundDetails` and the slow search (lines 108 to 242) go away. Planning calls `choosePeople` from this task on, so that every package still builds.
- [ ] Meta gets `customer_file_source: 'USER_PROVIDED_ONLY'`, because found details are no longer sent. Check the value in Meta's documentation first.
- [ ] Tests first: every criterion of Story 1 except workflow copies, which task 4 has. Two leads with one phone, of which only one has a date, send only the details of that one. The number of leads equals people plus all groups.
- [ ] The estimate also takes `companyCountries` and `audienceId`. Stored countries win over sent ones, and an audience of another workspace answers 404. With `audienceId` the leads that a workflow added count too.
- [ ] Extend both speed tests to 100,000 found emails and phones in the workspace. 50,000 leads stay under 2,000 ms. Each phone is read once, not once for each platform.
- [ ] `pnpm vitest run packages/connections apps/api/src/audiences` and `pnpm vitest run --project speed` pass. Commit.

### Task 8: The sync sends only those people

**Files:** `packages/workflows/src/audiences/{plan-audience,member-details,send-audience,audience-tools,ensure-audience}.ts`, `packages/database/src/queries/{audience-syncs,audience-members}.ts`, `packages/database/src/schema/audience.ts`, `packages/connections/src/google-ads/requests.ts`, a new migration, and the test helpers below

**Produces:** `audience_targets.left_out jsonb`, and `audience_syncs.left_out_count` instead of `without_details_count`. `mayRemove(target)` and `mayAdd(target)` instead of `mayReachPlatform`. `MatchDetails.agreedOn?: string`, filled for Google only.

- [ ] The test helpers come first: `open-audiences.ts`, `open-ads-api.ts`, `ads-scenarios.ts`, `open-tenants.ts` and `route-cases.ts` get leads in the United States, a company that works there, and stored `us_notice` and `google_first_party` ticks. Otherwise nearly every old test sends nobody.
- [ ] Planning reads all leads, calls `choosePeople`, then writes the members in pages. A step that starts again first removes its plan's mark from all members, and begins from the start.
- [ ] `mayRemove` needs an account that is not stopped and no example data. `mayAdd` also needs the company's countries, a list, an audience that is not paused, and for Google a `google_first_party` tick that covers the ways to match. Without `mayAdd` no audience is created at the platform.
- [ ] Whether the other two ticks cover a person is decided for each person. Planning keeps somebody from `unconfirmed` only when they were sent before and every detail that was sent is still among their details. It never adds or changes anything for them.
- [ ] Google gets `consent` with both fields `CONSENT_GRANTED` for a person with `agreedOn`, and no `consent` for the others, in one request. A changed date sends the person again at Google, and nothing at Meta and LinkedIn.
- [ ] Tests first, in a new file because `audience-sync.test.ts` is almost full: the criteria of Story 1 from the lead to the fake platform, also for a lead that a workflow added. The crash from "Review focus". Phone is switched on without a new tick: no phone is sent, and nobody is taken out. No Google tick: nobody is sent to Google. No email, phone or name in the Temporal history.
- [ ] Change `audiences.test.ts:148`, which today expects that a missing tick also stops removals.
- [ ] `pnpm vitest run --project database packages/workflows packages/database` passes. Commit.

### Task 9: Take people out again

**Files:** `packages/database/src/queries/{audience-syncs,audience-schedule,audience-view,audience-members}.ts`, `packages/workflows/src/audiences/{plan-audience,audience-workflows,send-audience,audience-tools,audience-maintenance,audience-activity-types}.ts`, `packages/shared/src/{audience-words,audience-contract}.ts`, `apps/web/e2e/ads/other-areas.spec.ts:30`, `apps/web/app/connect/describe-accounts.ts`, `apps/web/app/ads/audience-notices.tsx`, `apps/web/app/lists/describe-list.ts:109`, `apps/web/app/leads/dialogs/list-dialogs.tsx:134-173`

- [ ] The removal run for do not contact becomes a run for everybody who may not be sent any more. It uses `choosePeople` and never adds. Somebody stays only while every detail that was sent may still be sent, and is otherwise taken out whole. It starts once a day for paused audiences and deleted lists, next to the immediate start for do not contact.
- [ ] While a platform is signed out the same planning runs without calling the platform, so the number of people to take out is known.
- [ ] Tests first:
  - A deleted date, a changed country or a stricter table takes a person out within a day, in a running and a paused audience and after the list was deleted. Nobody is added to the last two.
  - In a paused audience, a colleague whose email may be sent is taken out when the shared phone that was sent with it goes on do not contact.
  - A missing tick or company country stops additions, and a removal still goes out.
  - 30 days after the list was deleted, everybody from it is taken out.
  - Signed out with three people to take out: the page says 3. After the sign-in those three go first, also in a paused audience.
- [ ] Change the test at `audience-sync.test.ts:339`. A person whose email changed while the audience is paused is now taken out.
- [ ] Use the words of "Exact words" below. Replace "People already in it stay there." with "It adds nobody, and still takes out people who may not be sent any more."
- [ ] `pnpm vitest run` and `pnpm --filter @swift-wing/web run e2e e2e/ads` pass. Commit, and open pull request 2.

## Part 3: record who agreed, and where the company works (stories 3 and 4)

### Task 10: The import asks

**Files:** `packages/shared/src/{guess-columns,list-contract,find-mapping-problems}.ts`, `apps/api/src/imports/{read-import-form,prepare-rows,register-import-routes}.ts`, `packages/database/src/queries/{imports,choose-import-rows}.ts`, `apps/web/app/lists/import/`, new `apps/web/app/lists/import/agreement-questions.tsx`, a new migration with `imports.dated_count`, `unread_date_count` and `updated_count`

**Produces:** a form part `agreement`: `{ purpose: 'ads' | 'emails'; order: 'day_first' | 'month_first' | null; how: string | null }`, with `how` of 1 to 300 characters.

- [ ] Tests first:
  - Suggested as the date: a column with the name of the field, or one that mentions ads and holds dates in at least 80% of at least 3 filled rows. `Runs Meta ads`, `Ad group` and `Ad spend` are not.
  - `consent date`, `opt-in date` and `تاريخ الموافقة` bring the question. "Only emails" stores nothing, not even as an ordinary column.
  - The import asks for the order only when a date in the file can be read in two ways and no other date in the column decides it.
  - A file with a date column and no answer to "How did they agree?" is refused by the page and by the API, unless a column holds the answers. A row with an empty answer gets no date.
  - A lead that is already in the list gets date and answer when it has none or an older date. Its other values stay. A date that somebody deleted by hand does not come back from the same file.
  - The result says, for example, "40 leads have a date when they agreed. 3 dates could not be read. 12 people were already in the list and got their date."
- [ ] Build, run `pnpm vitest run` and `pnpm --filter @swift-wing/web run e2e e2e/lists/import.spec.ts`. Commit.

### Task 11: Typing and deleting a date

**Files:** `packages/database/src/queries/cells.ts:301-353`, `apps/api/src/leads/register-lead-routes.ts:111-134`, `apps/web/app/leads/store/create-list-store.ts:162-184`, `apps/web/app/leads/grid/use-editing.ts`, `apps/web/app/leads/phone/edit-values.tsx`, `apps/web/app/leads/dialogs/list-dialogs.tsx:48-76`

- [ ] Tests first:
  - A typed date is stored as `2026-04-03`. A date that can't be read answers 400 with the code `not_a_date`, and the grid and the phone show the reason instead of "Try again".
  - A typed date without an answer shows "Fill in 'How they agreed to ads' too. Without it the date does not count."
  - Deleting a date, by key, by edit or with its column, says that it changes this list only and offers do not contact. It does not stop somebody from emptying several cells in a row.
- [ ] Build, run `pnpm vitest run` and `pnpm --filter @swift-wing/web run e2e e2e/edit-leads.spec.ts`. Commit.

### Task 12: Where the company works

**Files:** `packages/shared/src/{settings-contract,audience-contract}.ts`, `apps/api/src/settings/register-settings-routes.ts`, `apps/api/src/audiences/{change-audiences,register-audience-routes}.ts`, `apps/web/app/settings/`, `apps/web/app/ads/`, `apps/web/app/lists/companies/chip-field.tsx`

- [ ] Tests first:
  - The first audience can't be saved without a country, in the page and in the API (422). Any member can give the first answer.
  - Settings show the answer, who gave it and when. A member who changes it gets 403 `admin_only`, also through the audience form.
  - A change keeps the old answer in the history and asks every audience for a new check, paused ones too.
  - It is a separate part of the settings request, because the part `workspace` also renames the workspace at Clerk.
- [ ] Build, run `pnpm vitest run` and `pnpm --filter @swift-wing/web run e2e e2e/settings.spec.ts e2e/ads`. Commit.

### Task 13: The two ticks

**Files:** `packages/shared/src/{audience-words,audience-contract}.ts`, `packages/database/src/queries/audiences.ts:115-146`, new `packages/database/src/queries/audience-permissions.ts`, `apps/web/app/ads/{audience-draft,audience-fields}.ts(x)`, `apps/web/app/routes/ads/audience.tsx`

- [ ] The estimate also returns `needs: { answers: { how: string; count: number }[]; hasUsPeople: boolean }`. The form shows each tick only when it is needed, with the five most common answers and "and 3 more", which opens the rest. The form sends the answers it showed, and only those are stored. The Google tick stays for Google.
- [ ] A tick is stored with its wording, the answers it covers, the platforms, the ways to match, the person and the time. It stays when the audience is deleted.
- [ ] Tests first:
  - A new platform, a new answer or one more way to match asks again. In the sync, a lead with an answer that no tick covers is left out as "Needs your confirmation", and the page of the audience asks for it.
  - The API saves an audience without a tick. Nobody who needs that tick is then sent.
  - An audience with only the old tick adds nobody.
- [ ] Build, run `pnpm vitest run` and `pnpm --filter @swift-wing/web run e2e e2e/ads`. Commit, and open pull request 3.

## Part 4: say how many, and what to do instead (stories 5, 6 and 8)

### Task 14: How many are left out, and why

**Files:** `apps/web/app/ads/{estimate-panel,describe-estimate,use-estimate,sync-history}.ts(x)`, new `apps/web/app/ads/left-out-groups.tsx`, new `apps/web/app/routes/ads/rules.tsx`, `apps/web/app/routes.ts`, `packages/database/src/queries/audience-view.ts`, `packages/shared/src/audience-words.ts`

- [ ] Tests first:
  - The form shows for each platform its people and the groups by country and reason, the largest first, five of them and then "and 12 more". When a country of the company closes everything, one line says so: "Your company works in Egypt, so nobody can be sent for now."
  - The page of the audience shows the groups of its last sync, and the history how many were left out.
  - One test sends the same leads through the estimate and through a sync, and compares people and groups.
  - `/ads/rules` shows every row of `adCountryRules` with its level, reason, certainty, source or "We have not read the law" and the day it was checked, and says "This is not legal advice."
  - The offers to find emails are gone from both ads pages.
- [ ] Build, run `pnpm vitest run` and `pnpm --filter @swift-wing/web run e2e e2e/ads`. Commit.

### Task 15: Reach them without a list

**Files:** new `apps/web/app/ads/{reach-without-list.tsx,describe-reach.ts}` and a test

- [ ] Tests first: the box shows when more than half of the leads are left out, with the country most of them are in, and not at exactly half. The steps open and close with the keyboard.
- [ ] The steps use the sentences of Story 6. Nothing is sent to Meta and no number is promised.
- [ ] Commit.

### Task 16: Before the first customer

**Files:** `docs/go-live.md`, `docs/glossary.md`, `docs/background-work.md:80-85`, `README.md:274`, `apps/web/e2e/ads/screens.spec.ts`

- [ ] Put every point of Story 8 into `docs/go-live.md`. That file has unsaved changes of another agent in the main checkout, so write this last and join both.
- [ ] Explain in `docs/glossary.md`: ad audience, level, agreement, own details, found details, left out, company country.
- [ ] Add the form, the page of an audience, the rules page, the import questions and the settings to the accessibility and width checks, in each new state.
- [ ] `pnpm verify` and `pnpm vitest run --project speed` pass. A fresh reviewer checks the whole branch against the design. Open pull request 4.

## Exact words

| Where                          | Words                                                                                                                                                                                                                                                                             |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agreement tick                 | They gave us these details themselves and agreed to ads on {Meta and LinkedIn}. It was their choice, not a condition.                                                                                                                                                             |
| United States tick             | Our privacy notice says that we share contact details with ad platforms. We follow opt-outs, including "Do not sell or share" requests, and put them on do not contact. The list has no sensitive details, such as health, religion, race or exact location, and nobody under 16. |
| Import, purpose                | What did these people agree to? _Ads on social networks_ or _Only emails_                                                                                                                                                                                                         |
| Import, order                  | How should we read {03/04/2026}? _3 April_ or _4 March_                                                                                                                                                                                                                           |
| Import, answer                 | How did they agree? For example: Tick box in our plugin, with a link to it                                                                                                                                                                                                        |
| Typed date refused             | Enter a day that is not in the future, like 2026-04-03.                                                                                                                                                                                                                           |
| Date deleted                   | The date is gone from this list only. Did this person withdraw? Put them on do not contact.                                                                                                                                                                                       |
| After do not contact           | We take them out of your audiences within a day. You also have to ask each ad platform to delete their details. _Copy the text_                                                                                                                                                   |
| The text to copy               | On {date} we removed people from the customer list audience [name] in the ad account [number], because they withdrew their agreement. Please delete every copy of their contact details that you still hold, and confirm this in writing.                                         |
| Signed out, people to take out | {3} people still have to be taken out at {Meta}. Sign in again, and we take them out first. Until then, pause the ads that use this audience in {Meta Ads Manager}.                                                                                                               |
| Company countries              | Where does your company work? Every country where it is registered, has an office, or has people working on these ads                                                                                                                                                             |

## Screens

The design wants changed pages drawn in `design/` first. `new-audience.elyx`, `settings.elyx` and other drawings have unsaved changes by the owner, so this work does not touch them. The new parts are drawn in new files: `design/blocks/{left-out-people,agreement-questions,reach-without-list,company-countries,audience-notices}.elyx` and `design/screens/{audience-rules,phone-new-audience}.elyx`. They are drawn in the task that builds them, before its code.

## Not in this plan

Story 7. Turning off the Instagram and Meta Ad Library columns and a switch for each data source, which are needed before the Meta app is handed in and get their own small plan. A page that lists everybody on do not contact. An audience that is deleted while its platform is signed out is deleted there after a sign-in to the same account within 30 days. After that, or after a move to another ad account, nothing can reach those people.
