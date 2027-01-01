# More enrichment columns

Status: the owner chose the columns on 2026-12-31. Stories 1 and 2 are built, and so is the grouped panel of story 6. It continues [lead-enrichment-database-design.md](lead-enrichment-database-design.md). Words are explained in [glossary.md](../../glossary.md).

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
| Tools it uses             | Website, only tools in our catalog                                | Free                         |
| Instagram followers       | Crawl4AI                                                          | $0.0009                      |
| TikTok followers          | Crawl4AI                                                          | $0.001                       |
| Google rating and reviews | Crawl4AI, then DataForSEO                                         | $0.0003, or $0.002           |
| Runs Meta ads now         | Crawl4AI, by website address                                      | $0.0015                      |
| Industry, company size    | Crawl4AI, one lookup fills both                                   | $0.0007                      |
| Founder name              | Website, Crawl4AI, LeadOcean, then Aviato                         | Free to $0.01                |
| Founder LinkedIn          | Comes with the founder name                                       | Free                         |
| Personal email            | LeadOcean, then Fiber                                             | $0.005, or $0.04             |
| Ask the website           | One question in the user's words, answered by AI from the website | About $0.002, at most $0.009 |

Tried on 25 Zid stores on 2026-12-31: Instagram followers answered for all 20 lookups that went through, Google Maps knew 14 of 22 by the same website address, and 3 of 20 had a running Meta ad that leads to their own website. Founder name, personal email and "Ask the website" were not tried enough to promise anything.

Tried on 80 WooCommerce sites in 14 Arab countries on 2027-01-01, through the whole run: industry answered for 47, Instagram followers for 41, the Google rating for 34, TikTok followers for 12, and 5 ran a Meta ad that we could find. The columns cost $0.15 together. 17 websites could not be read. Many of the sites were not stores, because WooCommerce is installed on other websites too. Company size was not tried.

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

## Story 4: reach the founder

- [ ] Before this story is built, 100 stores from a real list are tried. A column is built only when it is right for at least 20 of them, checked by hand. Otherwise it is dropped and the owner is told.
- [ ] A person counts as founder only when the source names them founder, co-founder or owner. A manager is never shown as founder.
- [ ] Every founder and every personal email shows its source.
- [ ] A personal email is stored apart from the work email, is marked as found by Swiftwing, and is left out of ad audiences until the country rules allow it.
- [ ] A person on "do not contact" is not looked up.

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
