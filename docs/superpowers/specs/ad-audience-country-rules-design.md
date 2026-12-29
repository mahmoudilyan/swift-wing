# Country rules for ad audiences

Status: waiting for approval, written on 2026-12-30. Nothing in here is legal advice. A lawyer has to confirm the rules before customers use them.

## Intent

A marketer sends a list to an ad platform and reaches only the people they may reach. Swiftwing leaves out everybody else, and says how many and why. When the law leaves out most of a list, as for stores in Saudi Arabia, the marketer learns how to reach them with ads that need no list.

The owner asked for this with one example: advertise a plugin on Instagram to all stores in Saudi Arabia that run on Zid. Uploading their contacts is most likely not allowed there. The owner chose rules for each country over blocking all found contacts, and over a warning only.

## What exists today

- An audience follows a list each day. It sends hashed emails and phones to Meta and Google Ads, and names, companies and job titles as well to LinkedIn.
- One tick, "We are allowed to use these people's details for ads", covers every country. It is stored with its wording, the person and the time.
- People on do not contact are left out, and taken out of audiences already sent.
- Google gets no contacts that Swiftwing found. Meta and LinkedIn get all of them.
- Google is told that every person agreed to ads, also when nobody asked them.
- The country of a lead is often empty. Nothing records when a person agreed, and nothing records a US state.
- No real ad account was ever connected, so no real audience has to be moved over.

## The rule

| Level         | Who can be sent                                                                            |
| ------------- | ------------------------------------------------------------------------------------------ |
| **Opt-out**   | Everybody who did not object                                                               |
| **Agreement** | People with a date on which they agreed to ads, and only with details they gave themselves |
| **Closed**    | Nobody                                                                                     |

| Country                                             | Level     | Why                                                                                                                                                                             | Certainty          |
| --------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| United States                                       | Opt-out   | We found no federal law that asks for consent before such an ad. Many states let people opt out. California protects business contacts too, and asks more of larger companies.  | Our reading        |
| Saudi Arabia                                        | Agreement | The data law allows marketing with details taken from the person directly and with their consent (Articles 25 and 26). No decision about matched ads was found.                 | Our careful choice |
| European Union, Iceland, Liechtenstein, Norway      | Agreement | Consent is the safe ground. European guidance leaves a narrow way for existing customers, which we do not use. France fined a company for such an upload without valid consent. | Our careful choice |
| Qatar, Oman                                         | Agreement | Both ask for consent before marketing. Whether matched ads count is not decided.                                                                                                | Our careful choice |
| United Kingdom, United Arab Emirates, Jordan        | Agreement | The law has exceptions, which we do not use until a lawyer confirms them.                                                                                                       | Our careful choice |
| Bahrain, Kuwait, every other country, and not known | Agreement | We have not read the law.                                                                                                                                                       | Not checked        |
| Egypt                                               | Closed    | Besides consent it asks for a licence for direct marketing, and one for sending data abroad.                                                                                    | Our careful choice |

**The strictest level wins.** It is taken from the country of the person and from every country the company works in, because the law at home can bind a company for people abroad: European and British law bind a company that is established there, and Saudi law covers all use of personal data inside the Kingdom. So the opt-out level counts only when a company that works only in the United States advertises to people in the United States.

**Only the country field of a lead can make the rule looser.** A phone number or a website ending from another country can make it stricter, never looser. A country that is empty or can't be read counts as not known.

**Found means that Swiftwing found it**, by a search, a paid lookup or on a website. Being public or hashed changes nothing.

The rule is the same for Meta, LinkedIn and Google Ads, and Google's own rule stays on top of it.

## What the marketer sees

```text
New audience                                   Up to 214 people on Meta

List      Zid stores, 2,100 leads              1,886 leads are left out
Send to   [x] Meta   [ ] LinkedIn              Saudi Arabia   1,702  No date when they agreed
Match by  [x] Email  [x] Phone                 Not known        120  No date when they agreed
                                               Germany           40  No date when they agreed
Your company works in  [ Saudi Arabia  v ]     Egypt             24  Can't be sent for now
                                               Why these rules?
Permission
How did they agree?                            Reach them without a list
[ Tick box in our plugin, link to it     ]     Make an ad in Meta for people in Saudi
[x] They gave us these details themselves      Arabia who run a business or a page, and
    and agreed to ads on Meta. It was          name your customer in the ad.
    their choice, not a condition.             [ Show the steps ]
```

## Story 1: leave out people who can't be sent

- [ ] A Saudi lead with an imported email and no date of agreement is not sent to Meta, LinkedIn or Google Ads. With a date it is sent.
- [ ] A Saudi lead with a date, whose only email was found by Swiftwing, is not sent to any platform. When it also has an imported phone, only the phone is sent.
- [ ] A US lead with an imported email is sent without a date when the company works only in the United States, and not when it also works in Saudi Arabia.
- [ ] A lead with the country United States and a phone number from Saudi Arabia needs a date. A lead without a country and with a US phone number needs one too.
- [ ] No lead in Egypt is sent, and a company that works in Egypt can send nobody.
- [ ] Two leads in one audience with the same email or phone are one person: the stricter country counts, and a date on one of them is enough.
- [ ] At the agreement level LinkedIn gets the hashed email only, never the name, company or job title.
- [ ] A found email stays found after a workflow or a saved search copies the lead. It stops being found when a person types another email.
- [ ] The rule holds for leads that a workflow adds to an audience, not only for those of the list.
- [ ] The phone of a person on do not contact is not sent, also when another lead has the same phone under another name. For entries from before this change this holds when their lead still exists.
- [ ] Google is told that a person agreed only when a date is stored.

## Story 2: take people out again

- [ ] A person whose date is deleted, whose country changes, or whose country gets a stricter level is taken out at the platform within a day.
- [ ] This also holds for a paused audience and for one whose list was deleted. Both add nobody.
- [ ] A missing tick, answer or company country stops additions, never removals.
- [ ] While a platform is signed out, the page of the audience says how many people still have to be taken out there, and how to stop the ads by hand. After the next sign-in they are taken out first.

## Story 3: record who agreed, and how

- [ ] Leads get a field "Agreed to ads on". An import suggests it only for columns whose name mentions ads.
- [ ] For a column such as "consent date" or "opt-in date" the import asks whether people agreed to ads on social networks or only to emails. For emails only it stores nothing.
- [ ] Only a real date that is not in the future counts. "Yes", "true" and an empty cell do not. The import asks how to read a date such as 03/04/2026.
- [ ] A date typed into a list is checked the same way. A workflow can read the field and never write it.
- [ ] The import result says how many leads have a date, and how many dates could not be read.
- [ ] The date stays when a lead is copied to another list, exported and imported again. Saved searches from before this change show it after their next update.
- [ ] Deleting the date changes that list only. The app says so, and offers do not contact for people who withdrew.
- [ ] An imported email or phone that Swiftwing found earlier in this workspace counts as found, unless its row has a date.
- [ ] When an audience has people who need an agreement, the form asks "How did they agree?" (10 to 500 characters) and shows the tick from the picture above, with the chosen platforms.
- [ ] When it has people in the United States at the opt-out level, it shows this tick instead: "Our privacy notice says that we share contact details with ad platforms. We follow opt-outs, including 'Do not sell or share' requests, and put them on do not contact. The list has no health data and nobody under 16."
- [ ] Answer, wording, platforms, person and time are stored, and stay when the audience is deleted. A new platform or a new answer asks for the tick again.
- [ ] When somebody joins the list later and needs a tick nobody gave, they are left out as "Needs your confirmation", and the page asks for it.

## Story 4: say where the company works

- [ ] The first audience asks "Where does your company work?" with the note "Every country where it is registered, has an office, or has people working on these ads". One or more can be chosen, and the audience can't be saved without an answer.
- [ ] The answer is kept for the workspace and shown in its settings, where only an admin can change it.
- [ ] A change is stored with the person and the time, and all audiences are checked again.

## Story 5: say how many are left out, and why

- [ ] The form shows for each platform how many people it gets, and how many leads are left out, grouped by country and reason, the largest group first. Five groups are shown, then "and 12 more".
- [ ] Each lead counts once for a platform. The reasons, in this order: "On do not contact", "Can't be sent for now", "No date when they agreed", "Swiftwing found these details", "Needs your confirmation", "No email or phone", "Same person as another lead".
- [ ] For the same leads, the number of people in the form is the number the next sync plans to have at the platform.
- [ ] The page of an audience shows the same groups from its last sync, and the history says how many were left out.
- [ ] "Why these rules?" opens a page with every level, the reason, how certain it is, a link to the source or "We have not read the law", the day it was last checked, and the sentence that this is not legal advice. Page and rule come from one table in the code, so they can't differ.

## Story 6: reach them without a list

- [ ] When more than half of the leads are left out, the form shows "Reach them without a list" with the country most of them are in.
- [ ] The steps say: choose the country, suggest business owners and page admins as audience, name the customer in the ad, for example "Do you sell on Zid?", and later advertise again to people who reacted to the ad or the page on Meta.
- [ ] They say that Meta decides which suggestions exist in a country, that such ads also reach other people, and that ads to visitors of a website need their consent first at the agreement level.
- [ ] Swiftwing does not make the ad and does not promise a number.

## Story 7: found contacts in the United States

Built last, and switched on only when a source allows it.

- [ ] Each source of contacts is marked "may be used for ads" or not, with a link to its terms and the day they were checked. Not marked means no.
- [ ] A found email is sent at the opt-out level when its source is marked, and left out as "Swiftwing found these details" when it is not.
- [ ] The tick then also says that found contacts are in the list.

On 2026-12-30 no source is marked. None of the terms we read clearly allows ads.

## Story 8: before the first customer

`docs/go-live.md` gets these points:

- [ ] Get written permission from every data provider, not only for ads. BlitzAPI forbids passing its data on to customers of a product without a separate contract. QuickEnrich, Tomba and AI Ark limit it too, no licence for results was found for trykitt, and treg says that each provider's terms count.
- [ ] Ask a lawyer to confirm the table, with the questions below.
- [ ] Ask a lawyer whether Swiftwing has to register as a data broker because it sells contacts: in California, Texas, Oregon, Vermont, Connecticut and New Jersey. In California the registration is due on 31 January for the year before, costs about $9,500, and a missing one costs $200 a day. A registered broker also has to delete people on request through a state service, and that has to work first.
- [ ] Put into the terms for customers: Swiftwing uploads for them and on their order, they accept the platform's terms for customer lists, they answer for the consent they state, they tell people whose contacts were found (within 30 days in Saudi Arabia, a month in Europe), and they write a risk assessment before the first upload where the law asks for one.
- [ ] The agreement on data processing names Meta, LinkedIn and Google as recipients.
- [ ] Check the table every three months. Expected changes: the Saudi draft on marketing consent, the Saudi consumer law around May 2027, and California from 1 January 2027.

## For every story

- [ ] Tests are written first, `pnpm verify` passes, and the test for separate workspaces covers every new route.
- [ ] Counting a list of 50,000 leads takes under 2 seconds, in a workspace with 100,000 found emails and phones.
- [ ] New and changed pages pass the automatic WCAG 2.2 AA checks on a computer and a phone, and do not scroll sideways at 390 pixels.
- [ ] Changed pages are drawn in `design/` first.
- [ ] No test calls a real ad account.

## Approaches

1. **Rules for each country, chosen by the owner.** Reaches the most people within the law. Somebody has to keep the table up to date, and marketers have to record dates.
2. **Never send found contacts.** A small change, but contacts found in the United States are lost, and own contacts without consent would still go out.
3. **Warn and let the customer decide.** Reaches the most people, and lets customers break the law through Swiftwing.

## Not included

- Making or paying for ads in Swiftwing, and lookalike audiences.
- Rules for each US state. US territories such as Puerto Rico need a date until a lawyer says otherwise.
- An exception for company addresses such as info@. Many stores belong to one person, and then the address can be theirs.
- Asking people for consent, and telling people that their contacts were found.
- A list of each person left out. The groups have to be enough at first.
- Email, SMS, calls and WhatsApp. Agreement to ads allows none of them.
- Connecting to Zid. Its partner terms could not be read without a partner account.

## How it is built

**One place decides.** `packages/shared` holds the table and one function: countries, date and origin of the details go in, what may be sent or the reason comes out. The estimate and the sync both call it, so their numbers agree. It replaces the choice that `describeLead` and `createMatchCounter` make today.

**Origin is stored, not guessed.** Each lead stores for its name, email and phone whether Swiftwing found it, and from which source. The mark is set when Swiftwing writes the value, and moves with it. Today origin is guessed from texts and list types, only for Google, and copies lose it. Leads from before this change get their marks once, from stored lookups and store searches. The slow search for found texts then goes away for Google too.

**Do not contact stores phones** in one international form, apart from the keys that decide who is the same person. Colleagues who share a number stay two people.

**A daily check that only removes** is new, for paused audiences and deleted lists. Today those lose only people on do not contact.

**The date is part of what is stored for each person sent.** When it changes, Google gets the person again. People with and without a date go to Google in separate requests.

## Order

1. Story 1 and 2, with the stored origin.
2. Story 3 and 4.
3. Story 5 and 6.
4. Story 8, which needs no code and can start now.
5. Story 7, after a source allowed ads and a lawyer confirmed the United States.

Until 1 to 3 are finished, nothing of it is released.

## Left to the builder

- Names of columns and functions, and whether the rule runs in Postgres or in code.
- The exact words of errors, within the style of the app.

## Sources and what is not settled

Read on 2026-12-29 and 2026-12-30, and compared with the originals a second time. Some originals could not be opened, which the table says.

| Topic                                            | Source                                                                                                                                                                                                                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Saudi law, Articles 2, 25 and 26                 | [Law and regulation in one document](https://qadha.org.sa/files/shares/نظام%20حماية%20البيانات%20الشخصية%20ولوائحه%20التنفيذية.pdf), from a legal society                                                                                                         |
| Saudi regulation, Articles 11, 28 and 29         | [Umm Al-Qura](https://www.uqn.gov.sa/details?p=23595)                                                                                                                                                                                                             |
| Saudi cases about marketing without consent      | [IAPP](https://iapp.org/news/a/saudi-arabia-s-data-protection-authority-steps-up-enforcement)                                                                                                                                                                     |
| Saudi draft changes                              | [Clyde & Co](https://www.clydeco.com/en/insights/2026/10/sdaia-publishes-draft-amendments-to-the-pdpl)                                                                                                                                                            |
| Meta's terms for customer lists                  | [Meta](https://www.facebook.com/legal/terms/customaudience?locale=en_US)                                                                                                                                                                                          |
| Hashing does not make data anonymous             | [FTC](https://www.ftc.gov/policy/advocacy-research/tech-at-ftc/2024/07/no-hashing-still-doesnt-make-your-data-anonymous)                                                                                                                                          |
| California, customer lists at ad platforms       | [Regulations, sections 7050, 7053 and 7150](https://cppa.ca.gov/regulations/pdf/ccpa_regs_coic.pdf)                                                                                                                                                               |
| European guidance on customer lists              | [EDPB 8/2020](https://www.edpb.europa.eu/system/files/2021-04/edpb_guidelines_082020_on_the_targeting_of_social_media_users_en.pdf)                                                                                                                               |
| French fine                                      | [CNIL](https://www.cnil.fr/fr/transmission-de-donnees-un-reseau-social-des-fins-publicitaires-sanction)                                                                                                                                                           |
| United Kingdom                                   | [Data (Use and Access) Act 2025, section 70](https://www.legislation.gov.uk/ukpga/2025/18/section/70)                                                                                                                                                             |
| United Arab Emirates                             | [Law 45 of 2021](https://legaladviceme.com/legislation/166/uae-federal-decree-law-45-2021-protection-personal-data), not the official text                                                                                                                        |
| Jordan                                           | [Law 24 of 2023](https://vdpo.org/laws/jordan/personal-data-protection-law-24-2023-official-arabic-gazette.pdf), copy of the gazette                                                                                                                              |
| Oman                                             | [Royal Decree 68/2026](https://qanoon.om/p/2026/rd2026068/), copy of the gazette                                                                                                                                                                                  |
| Qatar                                            | Guideline of the National Cyber Security Agency on direct marketing, version 2.0 of 2022                                                                                                                                                                          |
| Egypt                                            | [Decree 816/2025](https://ahmedazimelgamel.blogspot.com/2026/02/816-2025.html), a private copy                                                                                                                                                                    |
| Data providers                                   | [treg](https://treg.to/terms), [BlitzAPI](https://www.blitz-api.ai/legal/terms), [QuickEnrich](https://www.quickenrich.io/terms), [Tomba](https://tomba.io/legal/terms-of-service), [AI Ark](https://ai-ark.com/terms), [trykitt](https://trykitt.ai/legal/terms) |
| Same limit for found contacts in another product | [Clay](https://university.clay.com/docs/clay-ads-compliance-best-practices)                                                                                                                                                                                       |

Questions for the lawyer:

- Is an ad shown to a matched person direct marketing in Saudi Arabia? The rule assumes yes.
- The Saudi law also allows some use of public data. Does that ever cover marketing?
- Is the general address of a store with one owner personal data?
- Do details that reach a plugin through Zid count as given by the person directly?
- Which contract covers sending hashed details from Saudi Arabia to Meta, does Meta sign it, and who assesses the risk?
- Do the terms of Meta, LinkedIn and Google contain the contract that California asks for?
- From where is Swiftwing run, and does the law there cover the lists of all customers? Is a rented server in Germany or Finland enough for European law?
- Is Swiftwing itself responsible for the contacts it finds, and who has to tell those people?
