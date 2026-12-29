# Before the first customer

What only the owner can do. [hosting.md](hosting.md) explains the technical steps. Nothing here is legal advice.

## Server and domain

- [ ] Order a server at Hetzner in the name of the company, in Germany or Finland. Start with 4 processors and 8 GB of memory.
- [ ] Turn on two-step sign-in at Hetzner, GitHub, Clerk, Stripe, treg, the domain and the storage.
- [ ] Choose the domain and point it at the server.
- [ ] Order storage for backups at another provider, or at least in another city. If it offers Object Lock or versions, keep deleted files for 30 days, so that somebody who takes over the server cannot delete the backups.
- [ ] Set up an outside service that asks `https://<domain>/ready` every minute and calls or messages you when it fails.

## Keys

- [ ] Create the passwords and keys for `deploy/.env` yourself. Use new ones, never those from development.
- [ ] Keep a copy in a password manager, with `RESTIC_PASSWORD` and `CONNECTION_KEY` marked as impossible to replace. Never keep `CONNECTION_KEY` next to the backups.
- [ ] Give a second person you trust a way to reach them.

## Sign-in with Clerk

- [ ] Create the production instance and add the DNS records it asks for. A development instance is not meant for customers.
- [ ] Repeat the settings from the [README](../README.md#setup): organizations are required, sign-in with email, password and code, first and last name.
- [ ] Create your own Google sign-in at Google Cloud. The shared one of Clerk works only in development.
- [ ] Do not let admins delete their organization.
- [ ] Sign up, invite a colleague, and sign in with Google once on the real domain. This was never tested, because the tests on a developer's computer use invented keys.

## Payments with Stripe

- [ ] Finish the verification of the company and turn on live payments.
- [ ] Decide on the plans, their prices and credits, and create them as the [README](../README.md#plans-and-payments) describes, with a restricted key.
- [ ] Add the webhook for `https://<domain>/webhooks/stripe`.
- [ ] Ask your tax adviser where you have to register for VAT. Leave `STRIPE_AUTOMATIC_TAX` off until then.
- [ ] Buy the smallest plan with a real card, and refund it.

## Money for data

- [ ] Decide what the treg account may spend in a month, and set a limit and a warning at treg if it offers them.
- [ ] Set `DEFAULT_MONTHLY_ALLOWANCE_MICROS`, the free credits of a new workspace. Everybody who signs up can spend that much of your money each month.
- [ ] Decide on `SIGNAL_DAILY_LIMIT_MICROS`, the most that the checks of all signals together may spend in a day. It is $5 unless you change it. You pay for these checks, they never use credits of a workspace, and the free credits do not limit them.
- [ ] Add up what 100 free workspaces cost you in the worst case, add 31 times the daily limit of the signals, which is $155 at $5 a day, and be fine with it.

## Email

- [ ] Open an account at a mail provider that accepts port 587, and add the SPF, DKIM and DMARC records it names to the domain.
- [ ] Use an address people can answer, for example `hello@<domain>`.
- [ ] Check that `OWNER_EMAIL` is read every day. Emails about failed backups go there.

## Terms, privacy and law

- [ ] Publish terms and a privacy policy, and set `TERMS_URL` and `PRIVACY_URL`. The sign-up page mentions them only when both are set.
- [ ] Name in the privacy policy who gets personal data: Hetzner, the backup storage, Clerk, Stripe, treg and its data sources, and the mail provider. Sign their data processing agreements.
- [ ] Name the platforms a customer can connect there too:
  - HubSpot, Slack, LinkedIn, Meta, Google Ads and the webhooks of a customer receive leads. HubSpot is also asked about leads by work email and website address.
  - Calendly sends us the name, the email and the meeting of people who book, also of those who never heard of Swiftwing. The message keeps these details until it is handled, and the rest of it goes after 60 days. A signal made from it keeps the name, the email and the meeting for 365 days, and the lead stays in the list of the customer.
- [ ] Prepare a data processing agreement for your customers, and an address for requests to see or delete data. Backups keep deleted data for up to 30 more days.
- [ ] Ask a lawyer about the Personal Data Protection Law of Saudi Arabia before you sell there:
  - May data about people in Saudi Arabia be stored in Germany or Finland, and on which conditions?
  - Which ground allows collecting work emails and phone numbers of people who never signed up, and do they have to be told?
  - What has to be true before a customer writes to them, by email, phone or WhatsApp?
  - Do you have to register, or name a representative or a data protection officer?
  - How fast must a data leak be reported, and to whom?
- [ ] Ask the same about the GDPR, because the server is in the EU.

## Connected platforms

- [ ] Create the production app at each platform you want to offer, and ask for the approvals in the [README](../README.md#connected-accounts). Some take weeks. A platform without keys is shown as not set up.
- [ ] Add `crm.objects.companies.read` to the HubSpot app as an optional scope before you deploy. HubSpot does not say what happens to a sign-in that asks for a scope the app does not list.
- [ ] List the HubSpot app before the 26th customer connects it. HubSpot allows 25 accounts until then.

These were tested only against stand-ins. Try each once with a real account:

- [ ] Calendly: connect, then book, move and cancel a meeting, and disconnect. Each step has to show in Signals within two minutes, and moving a meeting must not count again.
- [ ] HubSpot, with a developer test account: leave out customers in a signal, and check that a customer is held back and that somebody HubSpot does not know goes on.
- [ ] Hiring and funding: track a list of about 20 companies you know for a week, and compare the cost at treg with the prices in the [README](../README.md).

## The last day before

- [ ] Deploy, then check that `/ready` answers 200 and the certificate is valid.
- [ ] Check that a new backup is in the list each hour. Then set a wrong `AWS_SECRET_ACCESS_KEY` for one hour, and check that the email arrives.
- [ ] [Practise a restore](hosting.md#practise-it) with a real backup.
- [ ] Restart the server, and check that everything comes back.
- [ ] Open the website on a phone without Wi-Fi, also over IPv6.
