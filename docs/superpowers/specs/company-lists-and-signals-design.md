# Company lists, website script, signals and integrations

Status: built. Background work and money are explained in [background-work.md](../../background-work.md), and settings in the [README](../../../README.md).

## Intent

A marketer who sells to online stores builds a list of the stores on one platform in one region, without a developer or a data export. Afterwards the companies in their lists, and the ones that visit their website, start the next step by themselves.

Each criterion below passes or fails. There is no "mostly".

Not included: naming a company from an internet address, signals about hiring, funding or news, finding people at a company of a list, links that recognize one lead, and signals that come in through a webhook. The app does not show any of them.

## Story 1: build a list of companies by the tools they use

A marketer opens New list, chooses Companies, picks tools and countries, sees what they get, and pays for what was added.

- [ ] The address `/lists/new?technologies=salla,zid&countries=gulf` opens the page with these choices made. One press leads there, from the lists page while it is empty and from New list.
- [ ] Typing `سلة` finds Salla.
- [ ] Before anything is paid, the page shows how many companies have a known country in the selection, how many have none at the source, up to 10 examples, the price, and how long it takes.
- [ ] Pressing Create list twice in a row makes one list.
- [ ] A list holds each company once. Two shops on subdomains of the same platform are two companies. An address with and without `www` is one.
- [ ] Every company in the list is in a chosen country, or its Country is empty. The app never fills in a guessed country.
- [ ] A company whose website is gone, uses none of the chosen tools, or belongs to another country is not added and not charged.
- [ ] A company whose website could not be read is added with "Not confirmed". With a tool under "Does not use" it is left out instead.
- [ ] The credits spent are 2 for each added company. This also holds after an error at the source in the middle, a restart of the worker, a page that was read twice, a deleted list and a pressed Stop.
- [ ] Stores on one platform are visited one after another in the chosen pace, over all workers, lists and workspaces.
- [ ] When a platform asks to slow down, the list says what it waits for, how many were added, when it goes on, and that waiting costs nothing. Stop works at once. After 24 hours without an answer the list ends, and the rest is reported as not checked, unpaid.
- [ ] The result says how many companies were left out for each reason, and whether the search ended before it had read everything.

## Story 2: put the website script on a website

An admin adds a website, copies one line of code, and sees that it works.

- [ ] The install page checks in order whether the website answers, the code is on it, the page lets it load, and a visit came in. After a row that failed, later rows are skipped.
- [ ] A page view sent to `/collect` from the website is stored once. The same message again, from another website or with an unknown key stores nothing. Every answer is 204.
- [ ] Nothing is stored of browsers that send Global Privacy Control or Do Not Track, of known robots, of the office addresses and pages left out, and of checkout, payment, sign-in, account and admin pages.
- [ ] With "Ask the banner on the site", nothing is stored in the browser or sent before `allow()` was called.
- [ ] Sent forms are read only after an admin turned it on, and then only the email, the name and the company. Forms with a password for signing in or a card number are never read.
- [ ] The internet address of a visitor is never stored or logged.
- [ ] Visits without an email are gone after 30 days, all others after 90 days, at the next daily cleanup.
- [ ] The script is smaller than 4 KB and works under a content security policy that allows the web app for scripts and connections.
- [ ] Members can read and check websites. Only admins can add, change and remove them.

## Story 3: start actions from a signal

A marketer chooses what to watch, sees how often it would have happened, and chooses what happens then.

- [ ] A visitor who sent a form with a work email and opened the page the set number of times makes one signal, one lead and one started workflow, however often and by however many workers the visit is read.
- [ ] The same company within the rest time makes a signal that is held back, and starts nothing. The same goes for the daily limit, people who asked not to be contacted, the own company and lists that are left out. A lead that was held back does not start the workflows of its list either.
- [ ] A visit never changes a value of an existing lead. A free mail address never becomes a company.
- [ ] The first check of a website makes no signal. A tool that appears later makes one signal "started". A tool counts as stopped once two checks miss it and at least 2 days lie between them. A page that did not load, broke off, or asked to slow down makes none.
- [ ] The preview on the page uses the same rules as the job that records signals.
- [ ] Making, changing, switching off and deleting a signal changes its workflow in the same transaction. Removing a website switches off its signals and their workflows.
- [ ] The feed never names a person when only the company is known.
- [ ] What Swiftwing did after a signal is read from the workflow run and never copied.

## Story 4: see every connection in one place

- [ ] Settings, Integrations lists the website script, ad platforms, HubSpot, Slack, webhooks, and guides for Zapier, Make and n8n. Each one works today.
- [ ] Each shows its state: connected, signed out, not connected, or not set up on this server.
- [ ] The details name the audiences and workflows that use it, and what it sent in the last 7 days, before somebody can disconnect it.
- [ ] `/settings/connected-accounts` leads to the new page.
- [ ] A search without a result offers the webhook.

## For every story

- [ ] No route lets a workspace read or change signals, websites, searches or lists of another one. One test covers every registered route, and fails when a new route is missing in it.
- [ ] Every page passes the automatic WCAG 2.2 AA checks on a computer and a phone, and does not scroll sideways at 390 pixels.
- [ ] Every page says when it shows sample data, when the server does not answer, and what is not set up on this server.

## Choices the criteria do not mention

- A search takes up to 10 tools, 30 countries and 5 tools that are not wanted. "Does not use" is offered only where a store platform tells which payment services are on.
- A workspace can have 20 websites. Each has its own key.
- A signal takes a page 1 to 50 times within 1 to 30 days, rests 0 to 90 days, and acts 1 to 1,000 times a day. Days are counted in UTC.
- Emails and phone numbers from a website count as found by Swiftwing, so Google Ads never receives them. An email that a visitor typed on the customer's own website is the customer's own.
