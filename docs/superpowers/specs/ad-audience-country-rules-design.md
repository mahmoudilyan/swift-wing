# Country rules for ad audiences

Status: approved by the owner on 2027-01-01. Written on 2026-12-30, corrected on 2027-01-01 after a second legal check. Nothing in here is legal advice. A lawyer has to confirm the rules before customers use them.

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

| Country                                           | Level                      | Why                                                                                                                                                                                                                                                                                                                                                                           | Certainty          |
| ------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| United States                                     | Opt-out                    | We found no federal law that asks for consent before ads are shown to the people on a list. Outside California, people addressed in their job are mostly left out of the state privacy laws. We follow every opt-out anyway. California asks more of larger companies.                                                                                                        | Our reading        |
| Saudi Arabia                                      | Agreement, and off for now | The data law allows marketing with details taken from the person directly and with their consent (Articles 25 and 26). Sending details abroad needs its own ground (Article 29), and consent is not one of those listed. It is not settled that the standard contract covers a daily upload. Once it is on, we send to Meta only, and only after a Saudi lawyer confirmed it. | Not settled        |
| European Union, Iceland, Liechtenstein and Norway | Agreement                  | Consent is the safe ground. European guidance leaves a narrow way for existing customers, which we do not use. France fined a company for uploading contact details to a social network for ads without valid consent.                                                                                                                                                        | Our careful choice |
| Qatar, Oman and Morocco                           | Agreement                  | All three ask for consent before marketing. Whether matched ads count is not decided.                                                                                                                                                                                                                                                                                         | Our careful choice |
| United Kingdom, United Arab Emirates and Jordan   | Agreement                  | The law has exceptions, which we do not use until a lawyer confirms them.                                                                                                                                                                                                                                                                                                     | Our careful choice |
| Bahrain and Kuwait                                | Agreement                  | Bahrain allows other grounds, but its authority is reported to ask for consent. In Kuwait an older law forbids some uses without consent, and its reach is unclear.                                                                                                                                                                                                           | Not settled        |
| Switzerland, every other country, and not known   | Agreement                  | We have not read the law.                                                                                                                                                                                                                                                                                                                                                     | Not checked        |
| Egypt                                             | Closed                     | Besides consent, the law asks for a licence for direct marketing, and one for sending data abroad. The law also follows Egyptian citizens who live abroad.                                                                                                                                                                                                                    | Our careful choice |

**The strictest level wins.** It is taken from the country of the person and from every country the company works in, because the law at home can bind a company for people abroad: European and British law bind a company that is established there, and Saudi law covers all use of personal data inside the Kingdom, and the use of data about people who live there by anybody abroad. So the opt-out level counts only when a company that works only in the United States advertises to people in the United States.

**Only the country field of a lead can make the rule looser.** A phone number or a website ending from another country can make it stricter, never looser. A country that is empty or can't be read counts as not known.

**Found means that Swiftwing found it**, by a search, a paid lookup or on a website. Being public or hashed changes nothing.

The country rule is the same for Meta, LinkedIn and Google Ads. Each platform adds its own:

- **Meta** comes first.
- **LinkedIn** forbids apps that hold content scraped from LinkedIn, also when it was bought from somebody else. It is not connected until it is known for each stored field whether it can come from LinkedIn.
- **Google** takes only details the customer collected itself, never bought ones. Aiming ads at a list needs 90 days of history and more than $50,000 spent, so it is of little use to small stores. It comes last.

## What the marketer sees

```text
New audience                                   Up to 214 people on Meta

List      Zid stores, 2,100 leads              1,886 leads are left out
Send to   [x] Meta   [ ] LinkedIn              Saudi Arabia   1,702  Can't be sent for now
Match by  [x] Email  [x] Phone                 Not known        120  No date when they agreed
                                               Germany           40  No date when they agreed
Your company works in  [ United States v ]     Egypt             24  Can't be sent for now
                                               Why these rules?
Permission
How did they agree?                            Reach them without a list
[ Tick box in our plugin, link to it     ]     Make an ad in Meta for people in Saudi
[x] They gave us these details themselves      Arabia who run a business or a page, and
    and agreed to ads on Meta. It was          say in the ad what kind of business it is
    their choice, not a condition.             for.  [ Show the steps ]
```

## Story 1: leave out people who can't be sent

- [ ] A Saudi lead with an imported email and no date of agreement is not sent to Meta, LinkedIn or Google Ads. With a date it is still not sent while Saudi Arabia is off. Once it is on, it is sent to Meta only.
- [ ] A lead in Germany with a date, whose only email was found by Swiftwing, is not sent to any platform. When it also has an imported phone, only the phone is sent.
- [ ] A US lead with an imported email is sent without a date when the company works only in the United States, and not when it also works in Saudi Arabia.
- [ ] A lead with the country United States and a phone number from Saudi Arabia needs a date. A lead without a country and with a US phone number needs one too.
- [ ] No lead in Egypt is sent, and a company that works in Egypt can send nobody. The same holds for Saudi Arabia while it is off, because the customer there would send the details abroad.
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
- [ ] After somebody withdrew, the app says that the customer also has to ask the platform to delete the details, and gives the text for it.
- [ ] While a platform is signed out, the page of the audience says how many people still have to be taken out there, and how to stop the ads by hand. After the next sign-in they are taken out first.
- [ ] When somebody chooses another ad account than before, the choice says that the old audiences stay in the old account, that Swiftwing can't take anybody out of them any more, and to delete them there. It counts every audience that is still there, also one that was removed in Swiftwing but that the platform kept, and says how many people in them may no longer be there.

## Story 3: record who agreed, and how

- [ ] Leads get a field "Agreed to ads on". An import suggests it only for columns whose name mentions ads.
- [ ] For a column such as "consent date" or "opt-in date" the import asks whether people agreed to ads on social networks or only to emails. For emails only it stores nothing.
- [ ] Only a real date that is not in the future counts. "Yes", "true" and an empty cell do not. The import asks how to read a date such as 03/04/2026.
- [ ] A date typed into a list is checked the same way. A workflow can read the field and never write it.
- [ ] The import result says how many leads have a date, and how many dates could not be read.
- [ ] The import asks "How did they agree?" and stores the answer with each lead, next to the date. A date without it does not count. Saudi law asks for proof of the time and the way for each person.
- [ ] The date stays when a lead is copied to another list, exported and imported again. Saved searches from before this change show it after their next update.
- [ ] Deleting the date changes that list only. The app says so, and offers do not contact for people who withdrew.
- [ ] When an imported file clearly says that somebody in the list said no or withdrew, the import takes their date and answer away in that list, says so before and after, and the same file cannot bring the date back. A row older than the date changes nothing. Decided on 2027-01-02.
- [ ] An imported email or phone that Swiftwing found earlier in this workspace counts as found. A date does not change that. It stops being found when the person confirms it in a form of the customer.
- [ ] When an audience has people who need an agreement, the form shows the stored answers to "How did they agree?" and the tick from the picture above, with the chosen platforms.
- [ ] When it has people in the United States at the opt-out level, it shows this tick instead: "Our privacy notice says that we share contact details with ad platforms. We follow opt-outs, including 'Do not sell or share' requests, and put them on do not contact. The list has no sensitive details, such as health, religion, race or exact location, and nobody under 16."
- [ ] Answer, wording, platforms, person and time are stored, and stay when the audience is deleted. A new platform or a new answer asks for the tick again.
- [ ] When somebody joins the list later and needs a tick nobody gave, they are left out as "Needs your confirmation", and the page asks for it. It does not ask after the list was deleted, because nobody joins any more, and the settings then show no ticks and no numbers. Before the first sync has counted, it says so and asks only when a tick that was given does not cover everything.
- [ ] At most 500 answers of up to 300 characters each can be confirmed for one audience, the most common first. People with other answers are left out, and the form and the page say so instead of asking for a tick. Somebody who was sent before stays, and is counted as kept.

## Story 4: say where the company works

- [ ] The first audience asks "Where does your company work?" with the note "Every country where it is registered, has an office, or has people working on these ads". One or more can be chosen, and the audience can't be saved without an answer.
- [ ] The answer is kept for the workspace and shown in its settings, where only an admin can change it.
- [ ] A change is stored with the person and the time, and all audiences are checked again.

## Story 5: say how many are left out, and why

- [ ] The form shows for each platform how many people it gets, and how many leads are left out, grouped by country and reason, the largest group first. Five groups are shown, then "and 12 more groups", which opens the rest. People who wait for a tick are the group "Needs your confirmation", and giving the tick moves them at once.
- [ ] Each lead counts once for a platform. The reasons, in this order: "On do not contact", "Can't be sent for now", "No date when they agreed", "Swiftwing found these details", "No email or phone", "Needs your confirmation", "Same person as another lead".
- [ ] For the same leads, the number of people in the form is the number the next sync plans to have at the platform.
- [ ] The page of an audience shows the same groups from its last sync, and the history says how many were left out.
- [ ] "Why these rules?" opens a page with every level, the reason, how certain it is, a link to the source or "We have not read the law", the day it was last checked, and the sentence that this is not legal advice. Page and rule come from one table in the code, so they can't differ.

## Story 6: reach them without a list

- [ ] When more than half of the leads are left out, the form shows "Reach them without a list" with the country most of them are in.
- [ ] The steps say: choose the country, suggest business owners and page admins as audience, say in the ad who it is for, for example "An app for stores on Zid", and later advertise again to people who reacted to the ad or the page on Meta.
- [ ] They say: use no logo of another company, ask that company before you use its name, and put your own company and contact details in the ad.
- [ ] They say that Meta decides which suggestions exist in a country, that such ads also reach other people, and that ads to visitors of a website need their consent first at the agreement level.
- [ ] Swiftwing does not make the ad and does not promise a number.

## Story 7: found contacts in the United States

Built last, and switched on only when a source allows it.

- [ ] Each source of contacts has an answer to three questions: may we sell its data and through which account, may it be used for ads, and can it hold data from Meta or LinkedIn. Each has a link to its terms and the day they were checked. No answer means no.
- [ ] A found email is sent at the opt-out level when all three answers allow it, and left out as "Swiftwing found these details" when it is not.
- [ ] The tick then also says that found contacts are in the list.

On 2027-01-01 no source clearly allows ads to people it found. TheirStack promotes ads to its companies, which are not people.

## Story 8: before the first customer

`docs/go-live.md` gets these points:

- [ ] Get written permission from every data provider, not only for ads. BlitzAPI forbids passing its data on to customers of a product without a separate contract. QuickEnrich, Tomba and AI Ark limit it too, no licence for results was found for trykitt, and treg says that each provider's terms count.
- [ ] Register the company first. Meta checks the business before other companies may connect, LinkedIn asks for a registered one, and an agreement to ads has to name the company.
- [ ] TheirStack allows selling its data only to the holder of a paid account, not to a customer of treg as we read it, and results may not be shared between customers. MillionPhones forbids resale. MillionVerifier allows it with an own account.
- [ ] Turn off the columns that read Instagram and the Meta Ad Library before the Meta app is handed in. Meta forbids collecting or buying such data and may close the app and the ad account.
- [ ] Ask a lawyer to confirm the table, with the questions below.
- [ ] Sell no found contacts of people in the United States until this is solved:
  - Oregon asks for registration before the first one, whatever the size of the company.
  - California asks for it when half of the revenue comes from details of Californians, or at 100,000 of them in a year. A new broker needs an account and a fee before it starts. Nothing is due on 31 January 2027 when nobody outside got found contacts in 2026.
  - Connecticut, Vermont and New Jersey have exceptions for people addressed in their job. They are not certain.
  - Texas counts only people who live there, so it most likely does not apply at first.
  - Colorado forbids listing a mobile number in a directory for business without consent. Whether a lookup counts is not settled, and sellers of contacts are being sued.
- [ ] Put into the terms for customers: Swiftwing uploads for them and on their order, they accept the platform's terms for customer lists, they answer for the consent they state, the product acts on their order for lists they import, and as a seller of its own for contacts it finds. For those the company tells people itself where the law asks for it (within 30 days in Saudi Arabia, in Europe at the latest when the contact is first passed on), and customers have their own duty. They also agree that they write a risk assessment before the first upload where the law asks for one.
- [ ] The agreement on data processing names Meta, LinkedIn and Google as recipients.
- [ ] Keep one list of people who objected to Swiftwing itself. It holds for all workspaces, searches and lookups.
- [ ] Check the Saudi gazette every month, because the draft on marketing starts 60 days after it is published. Check the rest of the table every three months. The Saudi consumer law starts around 26 May 2027.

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
- Which people may be searched, looked up and refreshed. That needs its own design: Europe and the United Kingdom are left out at first.
- Email, SMS, calls and WhatsApp. Agreement to ads allows none of them.
- Connecting to Zid. Its partner terms could not be read without a partner account.

## How it is built

**One place decides.** `packages/shared` holds the table and one function: countries, date and origin of the details go in, what may be sent or the reason comes out. The estimate and the sync both call it, so their numbers agree. It replaces the choice that `describeLead` and `createMatchCounter` make today.

**Origin is stored, not guessed.** Each lead stores for its name, email and phone whether Swiftwing found it, and from which source. The mark is set when Swiftwing writes the value, and moves with it. Today origin is guessed from texts and list types, only for Google, and copies lose it. Leads from before this change get their marks once, from stored lookups and store searches. The slow search for found texts then goes away for Google too.

**Do not contact stores phones** in one international form, apart from the keys that decide who is the same person. Colleagues who share a number stay two people.

**A daily check that only removes** is new, for paused audiences and deleted lists. Today those lose only people on do not contact.

**The date is part of what is stored for each person sent.** When it changes, Google gets the person again. People with and without a date go to Google in separate requests.

## Order

0. Google is told that a person agreed only when a date is stored. This is wrong in the code today and is corrected first, on its own.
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

Read on 2026-12-29 and 2026-12-30, those for Qatar, Oman, Morocco, Bahrain and Kuwait again on 2027-01-01, and compared with the originals a second time. Some originals could not be opened, which the table says.

| Topic                                            | Source                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Saudi law, Articles 2, 25 and 26                 | [Law and regulation in one document](https://qadha.org.sa/files/shares/نظام%20حماية%20البيانات%20الشخصية%20ولوائحه%20التنفيذية.pdf), from a legal society                                                                                                                                                                                                                                                                                  |
| Saudi regulation, Articles 11, 28 and 29         | [Umm Al-Qura](https://www.uqn.gov.sa/details?p=23595)                                                                                                                                                                                                                                                                                                                                                                                      |
| Saudi cases about marketing without consent      | [IAPP](https://iapp.org/news/a/saudi-arabia-s-data-protection-authority-steps-up-enforcement)                                                                                                                                                                                                                                                                                                                                              |
| Saudi rules for sending data abroad, August 2024 | [Transfer regulation](https://www.wadiraksa.com/docs/transfer-regulation.pdf), Articles 2, 4 and 7, a copy                                                                                                                                                                                                                                                                                                                                 |
| Saudi consumer law of November 2026              | [Umm Al-Qura](https://www.uqn.gov.sa/decisions-and-regulations/4002491)                                                                                                                                                                                                                                                                                                                                                                    |
| Google, who may use customer lists               | [Google](https://support.google.com/adspolicy/answer/6299717?hl=en)                                                                                                                                                                                                                                                                                                                                                                        |
| LinkedIn, rules for apps                         | [LinkedIn](https://www.linkedin.com/legal/l/api-terms-of-use), section 3.1                                                                                                                                                                                                                                                                                                                                                                 |
| TheirStack, selling its data                     | [TheirStack](https://theirstack.com/en/docs/legal/terms-and-conditions), section 4.12                                                                                                                                                                                                                                                                                                                                                      |
| Colorado, mobile numbers                         | [Section 6-1-304](https://colorado.public.law/statutes/crs_6-1-304)                                                                                                                                                                                                                                                                                                                                                                        |
| Saudi draft changes                              | [Clyde & Co](https://www.clydeco.com/en/insights/2026/10/sdaia-publishes-draft-amendments-to-the-pdpl)                                                                                                                                                                                                                                                                                                                                     |
| Meta's terms for customer lists                  | [Meta](https://www.facebook.com/legal/terms/customaudience?locale=en_US)                                                                                                                                                                                                                                                                                                                                                                   |
| Hashing does not make data anonymous             | [FTC](https://www.ftc.gov/policy/advocacy-research/tech-at-ftc/2024/07/no-hashing-still-doesnt-make-your-data-anonymous)                                                                                                                                                                                                                                                                                                                   |
| California, customer lists at ad platforms       | [Regulations, sections 7050, 7053 and 7150](https://cppa.ca.gov/regulations/pdf/ccpa_regs_coic.pdf)                                                                                                                                                                                                                                                                                                                                        |
| European guidance on customer lists              | [EDPB 8/2020](https://www.edpb.europa.eu/system/files/2021-04/edpb_guidelines_082020_on_the_targeting_of_social_media_users_en.pdf)                                                                                                                                                                                                                                                                                                        |
| French fine                                      | [CNIL](https://www.cnil.fr/fr/transmission-de-donnees-un-reseau-social-des-fins-publicitaires-sanction)                                                                                                                                                                                                                                                                                                                                    |
| United Kingdom                                   | [Data (Use and Access) Act 2025, section 70](https://www.legislation.gov.uk/ukpga/2025/18/section/70)                                                                                                                                                                                                                                                                                                                                      |
| United Arab Emirates                             | [Law 45 of 2021](https://legaladviceme.com/legislation/166/uae-federal-decree-law-45-2021-protection-personal-data), not the official text                                                                                                                                                                                                                                                                                                 |
| Jordan                                           | [Law 24 of 2023](https://vdpo.org/laws/jordan/personal-data-protection-law-24-2023-official-arabic-gazette.pdf), copy of the gazette                                                                                                                                                                                                                                                                                                       |
| Oman                                             | [Royal Decree 68/2026](https://qanoon.om/p/2026/rd2026068/), copy of the gazette                                                                                                                                                                                                                                                                                                                                                           |
| Qatar                                            | [Guideline on electronic marketing](<https://ncsa.gov.qa/shared/document_library/94787172324409/33000/8860/1.0~41288b9d-9fd0-474b-9e8c-7eca3eedf743?mimetype=application/pdf&filename=Electronic%20Communications%20for%20Direct%20Marketing%20-%20Guideline%20for%20Regulated%20Entities%20(4).pdf>) of the National Cyber Security Agency, version 2.0 of 2022                                                                           |
| Morocco                                          | [Law 09-08](https://www.cndp.ma/wp-content/uploads/2023/11/Loi-09-08-Fr.pdf), in French                                                                                                                                                                                                                                                                                                                                                    |
| Bahrain                                          | [Law 30 of 2018 on personal data](<https://www.bahrain.bh/wps/wcm/connect/9956c467-1dd4-4bc6-a117-f88ca8f6f473/LAW+NO.+(30)+OF+2018+WITH+RESPECT+TO+PERSONAL+DATA+PROTECTION+LAW.pdf?MOD=AJPERES&CVID=o8-89-X>), and [News of Bahrain](https://www.newsofbahrain.com/en/article/businesses-warned-over-unwanted-marketing-messages) about the warning of the authority over unwanted marketing messages                                    |
| Kuwait                                           | [Law 20 of 2014 on electronic transactions](https://kdipa.gov.kw/wp-content/uploads/2022/08/%D9%82%D8%A7%D9%86%D9%88%D9%86-%D8%A7%D9%84%D9%85%D8%B9%D8%A7%D9%85%D9%84%D8%A7%D8%AA-%D8%A7%D9%84%D8%A7%D9%84%D9%83%D8%AA%D8%B1%D9%88%D9%86%D9%8A%D8%A9-20-%D9%84%D8%B3%D9%86%D8%A9-2014-%D9%85%D8%AA%D8%B1%D8%AC%D9%85-%D8%A8%D8%A7%D9%84%D9%84%D8%BA%D8%A9-%D8%A7%D9%84%D8%A7%D9%86%D8%AC%D9%84%D9%8A%D8%B2%D9%8A%D8%A9.pdf), a translation |
| Egypt                                            | [Decree 816/2025](https://ahmedazimelgamel.blogspot.com/2026/02/816-2025.html), a private copy                                                                                                                                                                                                                                                                                                                                             |
| Data providers                                   | [treg](https://treg.to/terms), [BlitzAPI](https://www.blitz-api.ai/legal/terms), [QuickEnrich](https://www.quickenrich.io/terms), [Tomba](https://tomba.io/legal/terms-of-service), [AI Ark](https://ai-ark.com/terms), [trykitt](https://trykitt.ai/legal/terms)                                                                                                                                                                          |
| Same limit for found contacts in another product | [Clay](https://university.clay.com/docs/clay-ads-compliance-best-practices)                                                                                                                                                                                                                                                                                                                                                                |

Questions for a lawyer in Saudi Arabia, the first one matters most:

1. When a person agreed to ads, may a company send their hashed email and mobile to Meta in the United States every day? Which purpose of Article 29(1) covers it, and is the standard contract enough when Article 4(2) of the transfer regulation speaks of a limited period and a limited number of people?
2. May a company in the United States find business contacts of people in the Kingdom and sell them, without their consent? Does it have to tell each person within 30 days?
3. Does this company have to register with the data authority, and does it need a data protection officer?
4. May a Saudi customer keep its leads on a server in Germany or Finland with a company in the United States, and with which contract?
5. Is the general address of a store with one owner personal data? Is our wording for the agreement right, in Arabic and English?

Questions for a lawyer in the United States, only before found US contacts are sold:

1. How do credits count towards the California test of half the revenue?
2. Is the exception for work contacts safe in Connecticut and Vermont?
3. Is a single lookup a directory in Colorado?

Answered by our own reading, without a lawyer: a rented server in Germany does not put all lists under European law, the advertiser writes the risk assessment, details that reach a plugin from Zid do not count as given directly, and the terms of Meta and Google largely contain the contract California asks for, while LinkedIn's are doubtful.
