# More enrichment columns

Status: the owner chose the columns on 2026-12-31. Stories 1, 2 and 3 are built, and so is the grouped panel of story 6. Story 4 is built on the owner's request of 2027-01-01, although the trial found a founder for fewer than 20 of 100 stores. It continues [lead-enrichment-database-design.md](lead-enrichment-database-design.md). Words are explained in [glossary.md](../../glossary.md).

## Intent

A marketer has a list of online stores and wants to know which ones are worth a message, and whom to write to. The first case is founders of stores that run on Zid. Swiftwing fills one column at a time, asks several sources in turn where that helps, and costs far less than Clay.

Each criterion below passes or fails.

Not included: writing or sending messages, copying every Clay column, columns that take any treg address, and sending found contacts to ad platforms. The last one follows the country rules, which are a design of their own.

## Approaches

| Approach                                                                 | Trade-off                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **Ready-made columns and "Ask the website", plus picked sources (used)** | Every column has a known price and was tried on real stores. We add new ones by hand |
| Any treg source as a column                                              | Most choice. Uneven prices and quality, and the user has to map fields               |
| Every Clay column                                                        | Longest to build. Most would stay empty for small stores                             |

The owner chose the first on 2026-12-31, with attractive sources picked from the second.

## The columns

The four that exist stay: work email, phone, company domain and job title. Prices are what the source charges us.

The names of the sources may be shown to customers. The name of treg, which we reach them through, is never shown.

| Column                    | Where the answer comes from, in this order                        | Data cost per answer         |
| ------------------------- | ----------------------------------------------------------------- | ---------------------------- |
| WhatsApp                  | Website of the store                                              | Free                         |
| Instagram                 | Website                                                           | Free                         |
| TikTok                    | Website                                                           | Free                         |
| Snapchat                  | Website                                                           | Free                         |
| Commercial registration   | Website                                                           | Free                         |
| Tools it uses             | Website, its Google tag container and the records of its domain   | Free                         |
| Tools in job posts        | JobsPipe                                                          | $0.006                       |
| Monthly visits            | Forager                                                           | $0.013                       |
| Instagram followers       | Crawl4AI                                                          | $0.0009                      |
| TikTok followers          | Crawl4AI                                                          | $0.001                       |
| Google rating and reviews | Crawl4AI, then DataForSEO                                         | $0.0003, or $0.002           |
| Runs Meta ads now         | Crawl4AI, by website address                                      | $0.0015                      |
| Industry, company size    | Crawl4AI, one lookup fills both                                   | $0.0007                      |
| Founder name              | QuickEnrich, Crawl4AI, LeadOcean, then Aviato                     | Free to $0.01                |
| Founder LinkedIn          | Comes with the founder name                                       | Free                         |
| Personal email            | Forager                                                           | $0.067                       |
| Ask the website           | One question in the user's words, answered by AI from the website | About $0.002, at most $0.009 |

Tried on 25 Zid stores on 2026-12-31: Instagram followers answered for all 20 lookups that went through, Google Maps knew 14 of 22 by the same website address, and 3 of 20 had a running Meta ad that leads to their own website. "Ask the website" was not tried enough to promise anything.

Tried on 80 WooCommerce sites in 14 Arab countries on 2027-01-01, through the whole run: industry answered for 47, Instagram followers for 41, the Google rating for 34, TikTok followers for 12, and 5 ran a Meta ad that we could find. The columns cost $0.15 together. 17 websites could not be read. Many of the sites were not stores, because WooCommerce is installed on other websites too. Company size was not tried.

Tools were tried on 100 Zid stores on 2027-01-01, for free. All 100 opened. Google Analytics was found on 89, Snap Pixel and Google Tag Manager on 79 each, the Meta Pixel and the TikTok Pixel on 68 each, Google Ads on 60 and Google Workspace on 35. A tool counts only when the website carries an account number for it, because Zid writes empty code for several tools on every store. What a company uses only inside, such as most of Zapier and Clay, leaves no trace on a website. "Tools in job posts" covers a part of that.

Founders were tried on the same 100 stores. The free source, QuickEnrich, named a founder or owner for 5 or 6, and the paid ones add a few more. That is below the 20 of 100 that story 4 asks for. The column was built all the same, because the owner asked for it by name on 2027-01-01. Apollo would add about 3, at $0.026 for each name, and was left out. A Google search for the owner of a store mostly returned other people.

Monthly visits were tried on 20 of the same Zid stores on 2027-01-01. Forager knew 9, and charged once more without a number. Akta knew 8, far fewer than the 90 of 100 it claims, and only 1 that Forager did not know. Where both answered, they differed by up to 38 times, so Akta was left out: numbers from two sources in one column cannot be compared. The number is an estimate, and says more about the order of stores than about the exact visits.

Personal emails were tried for 10 founders on 2027-01-01: 2 of Zid stores and 8 of other Saudi retailers. Forager found 4, both Zid founders among them, and 2 of the 4 addresses clearly match the name of the person. LeadOcean, Aviato, Limadata and LeadMagic found none, and neither did Fiber for the 5 it was asked about. They were left out. Ten people are few, so the true rate can be well below or above 4 of 10.

A personal email costs 6.7 credits, and the limit for one lead was 2.5. The owner raised it to 10 credits for new workspaces on 2027-01-01. A workspace that exists keeps its own limit. When every source of a column costs more than that limit, the panel says so instead of calling the column free.

## Story 1: a credit that buys more

- [x] One credit is $0.01 of data. It was $0.001.
- [x] The number exists once in the code. The copies in billing, workflows, settings and the API are gone.
- [x] A cost below one credit is shown with one decimal, such as "0.2 credits", and never as "1 credit" or "0".
- [x] A job post and a funding round keep their data cost of $0.001 and $0.01, which is now 0.1 and 1 credit.
- [x] No workspace gains or loses money through the change: stored amounts stay in millionths of a dollar.
- [x] A new workspace gets 100 free credits a month, and the $20 plan gives 1,000.

## Story 2: columns that need only the website

- [x] WhatsApp, Instagram, TikTok, Snapchat, commercial registration and tools are filled for a list with a website address in each row, without asking treg.
- [x] They cost no credits. A website that was read in the last 7 days is not read again.
- [x] A link that belongs to the store platform and not to the store is left out.

## Story 3: columns about the store

- [x] A follower count is stored as a number, so that a list can be filtered with "more than" and sorted.
- [x] A Google place counts only when its website is the website of the store. A name alone is never enough.
- [x] "Runs Meta ads now" says Yes only when a running ad leads to the website of the store. Otherwise it says "None found", never "No".
- [x] Industry and company size are paid once, even when both columns run.
- [x] A lookup without an answer costs nothing, unless its source charges for it. Then the price is named before the run.
- [x] A follower column never says that a store has no Instagram or TikTok when its website could not be read. The cell says "Failed", and can be tried again.
- [x] A website that keeps asking to slow down is left after 3 refusals, so that it does not hold the run open.

## Story 3b: tell real stores from other websites

WooCommerce is also installed on websites that sell nothing. Of 66 WooCommerce websites in Arab countries that opened on 2027-01-01, about 20 had 5 or more products with a price.

- [x] "Products for sale" counts the products with a price on a WooCommerce website. It is a number, so that a list can be filtered with "more than" before a paid column runs.
- [x] The column is free, and asks no paid source. It uses the public product list of the website, and obeys its robots.txt.
- [x] A website whose product list cannot be read shows the number of products with a price on its first page. When there is none either, the cell stays empty instead of saying 0.
- [x] A new company list with WooCommerce can leave out WooCommerce websites with fewer than 5 products for sale, at no cost to the customer. A website that does not show its products is left out too. The other platforms are made for stores alone, so the choice does not touch them.
- [x] With that choice on, a company costs 1 credit instead of 0.2, because only about one in three found websites is kept. The price is on the screen before the list is made.
- [x] A slow website gets 15 seconds to answer, and the first 2 MB of a page are read. The examples of a new company list still appear within about 8 seconds of checking.

## Story 3c: people at companies that use a tool

The people source knows few tools, and none of the people who use Clay. TheirStack reads tools from job posts and knows 32,765 of them. On 2027-01-01 it knew 115 companies in the Middle East and North Africa that use Clay. Of ten of them, the people source had 98 people, at no cost.

- [x] "Company uses is any of" suggests tools while the user types, from every tool TheirStack knows, each with the number of companies that use it. The suggestions work by keyboard and on a phone.
- [x] A search with this rule finds the companies first, and then the people at those companies who fit the other rules. The countries and the company size of the other rules narrow the companies too.
- [x] Before the list is made, the user sees how many companies use the tool, and some of the people at the first one. Seeing this is free for the user.
- [x] The user chooses how many companies to look in. Each company found costs 5 credits, and each person added costs 0.1. Both are on the screen before anything is spent, and nothing above the chosen numbers is charged.
- [x] Companies are fetched a few at a time. When enough people are found, no more companies are fetched or charged.
- [x] A company is charged even when nobody there fits the other rules. The screen says so.
- [x] The rule has to count for everyone in the search. Inside an "any" group it is refused, with the reason shown at the rule.
- [x] A question about the same tools and countries is paid to the source once in 7 days, for all workspaces together. A workspace can ask 20 new ones a day.
- [x] "Company uses is none of" works as before.

## Story 3d: stores on Storeep

TheirStack does not know Storeep, an online store platform. On 2027-01-01 all nine Storeep stores that were opened loaded files from `cdn.storeep.com`, and the people source had nobody at the eight that were looked up. So its stores are found under Companies, where a store comes with its phone and email, and not through "Company uses".

The company source knew 58 sites that load files of Storeep on 2027-01-01, before any filter. Storeep itself is one of them, some no longer open, and none of the five that were read had a country. So a Storeep list has to keep stores whose country is not known.

- [x] Storeep can be chosen under Companies, in "Their website uses" and in the filters that name tools.
- [x] A store counts as a Storeep store only when its page loads files of Storeep. The name alone is not enough.
- [x] The phone, email and social profiles of Storeep itself are never saved as those of a store.
- [x] The time shown before a list is made counts with the slow pace of stores that share one host.
- [x] When the text typed in "Company uses" names a tool that Companies knows, the suggestions also offer its stores. Choosing it opens Companies with that tool filled in, and keeps the rules for people.
- [x] When such a rule matches nobody, the same way to the stores is offered next to the advice.
- [x] Both work by keyboard and on a phone, and pass the WCAG 2.2 checks.

## Story 4: reach the founder

- [ ] Before this story is built, 100 stores from a real list are tried. A column is built only when it is right for at least 20 of them, checked by hand. Otherwise it is dropped and the owner is told.
- [x] A person counts as founder only when the source names them founder, co-founder or owner. A manager is never shown as founder.
- [x] Every founder and every personal email shows its source, and so does every other answer of a lookup.
- [x] A personal email is stored apart from the work email, is marked as found by Swiftwing, and is left out of ad audiences until the country rules allow it.
- [x] For a personal email, a person on "do not contact" is not looked up, and nothing is paid.
- [x] A work email for a founder is never looked up with the LinkedIn profile of somebody else in the same row.

## Story 5: ask the website

- [ ] The user types a question of up to 300 characters and chooses text, number or yes and no as the answer.
- [ ] Five rows can be tried first, at the usual price, before the whole list runs.
- [ ] The answer comes only from the website of the row. When it is not there, the cell says "Not on the website".
- [ ] The cell shows the page the answer came from.
- [ ] One answer never costs more than 1 credit.
- [ ] Text on a website cannot change the question or the form of the answer.

## Story 6: choosing a column

- [ ] The panel groups columns as People, Store, Social and Ads, and Ask the website, and has a search field.
- [x] Each column shows what it needs and the most it costs for one lead.
- [ ] The sources of a column can be switched off or put in another order before a run.
- [ ] All of it works by keyboard and on a phone, and passes the WCAG 2.2 checks.

## Order

1. The credit, because every price on the screens depends on it.
2. Website columns, then columns about the store.
3. The panel with groups.
4. The trial for founders and for "Ask the website", then what passed it.

Each story goes into Linear before its code is written.

## Before launch

The owner has to ask each source for permission to pass its answers on to customers, as [go-live.md](../../go-live.md) asks for the sources used today. This matters most for personal emails. The lawyer who looks at Saudi law has to be asked about personal emails and founder names as well.

## Left to the builder

How numbers are stored beside text, names of adapters, the wording of the AI instruction, and the exact limits of each source.
