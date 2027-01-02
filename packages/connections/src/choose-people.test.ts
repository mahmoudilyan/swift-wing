import type { AudienceLead } from '@swift-wing/database';
import { adCountryRules, adPlatforms } from '@swift-wing/shared';
import type { AdPlatform } from '@swift-wing/shared';
import { readPhoneDetails } from '@swift-wing/shared/phone';
import { describe, expect, test } from 'vitest';
import { choosePeople, countAsSent, createPeopleChooser } from './choose-people.ts';
import { hashDetail } from './match-keys.ts';
import { lead } from './testing/audience-lead.ts';

type Audience = Parameters<typeof choosePeople>[1];

const how = 'Tick box in our plugin';
const agreement = { on: '2026-04-03', how };
const everyWay = { name: true, email: true, phone: true };
const everything = { platform: 'meta', match: everyWay, confirmed: 'assumed' } as const;
const withSaudiOn = adCountryRules.map((rule) =>
  rule.countries.includes('SA') ? { ...rule, isOff: false } : rule,
);

const sameLead = { country: 'US', isCountryFound: false, phoneCountries: [], website: null };
const us = { country: 'United States' };
const germany = { country: 'Germany' };
const saudi = { country: 'Saudi Arabia' };
const ada = { name: 'Ada Lovelace', company: 'Engines', work_email: 'ada@engines.example' };
const grace = { name: 'Grace Hopper', company: 'Compilers', work_email: 'grace@compilers.example' };
const berlin = '+49 30 901820';
const newYork = '+1 212 736 5000';
const email = (value: string) => ({ emailHash: hashDetail(value) });

function choose(leads: readonly AudienceLead[], audience: Partial<Audience> = {}) {
  const chosen = choosePeople(leads, { ...everything, companyCountries: ['US'], ...audience });
  const leftOutCount = chosen.leftOut.reduce((total, { count }) => total + count, 0);
  expect(chosen.leadCount).toBe(leads.length);
  expect(chosen.people.length + leftOutCount).toBe(leads.length);
  return chosen;
}

function sent(leads: readonly AudienceLead[], audience: Partial<Audience> = {}) {
  return choose(leads, audience).people.map((person) =>
    Object.fromEntries(
      Object.entries(person).filter(([key, value]) => key !== 'memberId' && value !== undefined),
    ),
  );
}

function groups(leads: readonly AudienceLead[], audience: Partial<Audience> = {}) {
  return choose(leads, audience).leftOut.map(({ country, reason, count }) => [
    country,
    reason,
    count,
  ]);
}

describe('who may be sent', () => {
  test.each(adPlatforms)('no Saudi lead to %s while it is off, also with a date', (platform) => {
    const leads = [lead({ ...ada, ...saudi }), lead({ ...grace, ...saudi }, { agreement })];
    expect(groups(leads, { platform })).toEqual([['SA', 'closed', 2]]);
  });

  test('a Saudi lead with a date goes to Meta only, once it is on', () => {
    const leads = [lead({ ...ada, ...saudi }, { agreement }), lead({ ...grace, ...saudi })];
    const reached = (platform: AdPlatform) => sent(leads, { platform, rules: withSaudiOn });
    expect(reached('meta')).toEqual([email(ada.work_email)]);
    expect([reached('linkedin'), reached('google_ads')]).toEqual([[], []]);
  });

  test.each(adPlatforms)('no found email in Germany to %s, also with a date', (platform) => {
    const facts = { agreement, origins: { work_email: 'finder' } };
    expect(groups([lead({ ...ada, ...germany }, facts)], { platform })).toEqual([
      ['DE', 'found_details', 1],
    ]);
  });

  test('only the imported phone when the email was found', () => {
    const facts = { agreement, origins: { work_email: 'unknown' } };
    const leads = [lead({ ...ada, ...germany, phone: berlin }, facts)];
    expect(sent(leads)).toEqual([{ phoneHash: hashDetail('4930901820') }]);
    expect(sent(leads, { platform: 'google_ads' })).toEqual([
      { phoneHash: hashDetail('+4930901820') },
    ]);
  });

  test('a US lead without a date, only for a company that works only there', () => {
    const leads = [lead({ ...ada, ...us })];
    expect(sent(leads)).toEqual([email(ada.work_email)]);
    expect(groups(leads, { companyCountries: ['US', 'DE'] })).toEqual([['US', 'no_agreement', 1]]);
    expect(groups(leads, { companyCountries: [] })).toEqual([['US', 'no_agreement', 1]]);
    for (const closed of ['SA', 'EG']) {
      expect(groups(leads, { companyCountries: ['US', closed] })).toEqual([['US', 'closed', 1]]);
    }
  });

  test.each([
    ['a Saudi phone', { ...us, phone: '00966500000101' }, {}, ['SA', 'closed', 1]],
    ['a German phone', { ...us, phone: berlin }, {}, ['DE', 'no_agreement', 1]],
    ['a Saudi website', { ...us, company_domain: 'shop.com.sa' }, {}, ['SA', 'closed', 1]],
    ['a .eu website', { ...us, company_domain: 'shop.eu' }, {}, ['EU', 'no_agreement', 1]],
    ['no country and a US phone', { phone: newYork }, {}, [null, 'no_agreement', 1]],
    ['a country nobody knows', { country: 'Narnia' }, {}, [null, 'no_agreement', 1]],
    ['a found country', us, { origins: { country: 'store_website' } }, ['US', 'no_agreement', 1]],
    [
      'another lead of the person in Egypt',
      us,
      { other: [{ ...sameLead, country: 'EG' }] },
      ['EG', 'closed', 1],
    ],
    [
      'another lead of the person with a Saudi website',
      us,
      { other: [{ ...sameLead, website: 'https://shop.sa/' }] },
      ['SA', 'closed', 1],
    ],
    [
      'another lead of the person with a Saudi phone',
      us,
      { other: [{ ...sameLead, phoneCountries: ['SA'] }] },
      ['SA', 'closed', 1],
    ],
    [
      'another lead of the person without a country',
      us,
      { other: [{ ...sameLead, country: null }] },
      [null, 'no_agreement', 1],
    ],
    [
      'another lead of the person with a found country',
      us,
      { other: [{ ...sameLead, isCountryFound: true }] },
      ['US', 'no_agreement', 1],
    ],
    ...(
      [
        ['متجر.الاردن', 'JO', 'no_agreement'],
        ['متجر.المغرب', 'MA', 'no_agreement'],
        ['متجر.البحرين', 'BH', 'no_agreement'],
        ['متجر.السعودية', 'SA', 'closed'],
        ['κατάστημα.ελ', 'GR', 'no_agreement'],
        ['магазин.бг', 'BG', 'no_agreement'],
        ['shop.ею', 'EU', 'no_agreement'],
        ['shop.ευ', 'EU', 'no_agreement'],
        ['магазин.рф', null, 'no_agreement'],
        ['shop.com, shop.sa', 'SA', 'closed'],
        ['shop.com / shop.sa', 'SA', 'closed'],
        ['shop.com; https://shop.sa/ar', 'SA', 'closed'],
        ['shop.com، shop.sa', 'SA', 'closed'],
      ] as const
    ).map(
      ([website, country, reason]) =>
        [
          `the website ${website}`,
          { ...us, company_domain: website },
          {},
          [country, reason, 1],
        ] as const,
    ),
  ] as const)('%s makes the rule stricter', (_, texts, facts, expected) => {
    expect(groups([lead({ ...ada, ...texts }, facts)])).toEqual([expected]);
  });

  test.each(['shop.com', 'shop.io', 'shop.co', 'no website', 'shop.com / shop.io'])(
    '%s changes nothing',
    (website) => {
      expect(sent([lead({ ...ada, ...us, company_domain: website, phone: newYork })])).toHaveLength(
        1,
      );
    },
  );

  test('nobody in Egypt, also with a date', () => {
    expect(groups([lead({ ...ada, country: 'Egypt' }, { agreement })])).toEqual([
      ['EG', 'closed', 1],
    ]);
  });
});

describe('LinkedIn', () => {
  const platform = 'linkedin';
  const names = { firstName: 'Ada', lastName: 'Lovelace', company: 'Engines', countryCode: 'US' };

  test('gets the hashed email only at the agreement level', () => {
    const texts = { ...ada, ...germany, job_title: 'Founder' };
    expect(sent([lead(texts, { agreement })], { platform })).toEqual([email(ada.work_email)]);
    expect(
      sent([lead({ ...ada, ...us, job_title: 'Founder' })], {
        platform,
        companyCountries: ['DE', 'US'],
      }),
    ).toEqual([]);
  });

  test('gets name, company and title in the United States', () => {
    const texts = { ...ada, ...us, job_title: 'Founder' };
    expect(sent([lead(texts)], { platform })).toEqual([
      { ...email(ada.work_email), ...names, jobTitle: 'Founder' },
    ]);
  });

  test.each([
    ['found', { origins: { name: 'people_search' } }, 'found_details'],
    ['blocked', { isNameBlocked: true }, 'no_details'],
  ] as const)('gets no name that is %s', (_, facts, reason) => {
    expect(sent([lead({ ...ada, ...us }, facts)], { platform })).toEqual([email(ada.work_email)]);
    const nameOnly = { name: ada.name, company: ada.company, ...us };
    expect(groups([lead(nameOnly, facts)], { platform })).toEqual([['US', reason, 1]]);
  });

  test('cannot use a name without a company', () => {
    expect(groups([lead({ name: 'Ada Lovelace', ...us })], { platform })).toEqual([
      ['US', 'no_details', 1],
    ]);
  });
});

describe('leads that are one person', () => {
  test('share an email in the form of Google, or a phone, and the stricter country counts', () => {
    const gmail = { ...us, work_email: 'ada.l+work@gmail.com' };
    expect(groups([lead(gmail), lead({ work_email: 'adal@gmail.com', country: 'Egypt' })])).toEqual(
      [['EG', 'closed', 2]],
    );
    const leads = [
      lead({ ...ada, ...us, phone: '(212) 736-5000' }),
      lead({ ...germany, phone: '001 212 736 5000' }),
    ];
    expect(groups(leads)).toEqual([['DE', 'no_agreement', 2]]);
  });

  test('a date on one of them is enough, and only that one gives the details', () => {
    const leads = [
      lead({ ...ada, ...germany, phone: berlin }),
      lead({ ...grace, ...germany, phone: '030 901820' }, { agreement }),
    ];
    const { people, leftOut } = choose(leads);
    expect(people).toMatchObject([
      { ...email(grace.work_email), phoneHash: hashDetail('4930901820') },
    ]);
    expect(leftOut).toEqual([{ country: 'DE', reason: 'same_person', count: 1 }]);
  });

  test('share name and company, only when they have no email', () => {
    const names = { name: 'ADA  Lovelace', company: 'engines' };
    const withoutEmail = [
      lead({ ...names, ...us, phone: newYork }),
      lead({ name: 'Ada Lovelace', company: 'Engines', country: 'Egypt' }),
    ];
    expect(groups(withoutEmail)).toEqual([['EG', 'closed', 2]]);
    expect(groups([lead({ ...ada, ...us }), lead({ ...names, country: 'Egypt' })])).toEqual([
      ['EG', 'closed', 1],
    ]);
    const oneWord = { name: 'Ada', company: 'Engines' };
    expect(
      groups([lead({ ...oneWord, ...us, phone: newYork }), lead({ ...oneWord, ...saudi })]),
    ).toEqual([['SA', 'closed', 2]]);
  });

  test('share a Google mailbox under both of its domains, and Google gets it as written', () => {
    const leads = [
      lead({ ...us, work_email: 'a.da@googlemail.com' }),
      lead({ ...us, work_email: 'ada@gmail.com' }),
    ];
    expect(sent(leads, { platform: 'google_ads' })).toEqual([email('ada@googlemail.com')]);
  });

  test('are not joined by a made-up number, which is never sent', () => {
    const phone = '+971 50 000 0000';
    const emirates = { country: 'United Arab Emirates', phone };
    const leads = [
      lead({ ...ada, ...emirates }, { agreement }),
      lead({ ...grace, ...emirates }, { agreement }),
      lead({ work_email: 'egypt@shop.example', country: 'Egypt', phone }),
      lead(emirates, { agreement }),
    ];
    expect(sent(leads)).toEqual([email(ada.work_email), email(grace.work_email)]);
    expect(groups(leads)).toEqual([
      ['EG', 'closed', 1],
      ['AE', 'no_details', 1],
    ]);
  });

  test('are one along a chain, in every order', () => {
    const chain = [
      lead({ work_email: 'a@engines.example', ...us }),
      lead({ work_email: 'b@engines.example', phone: newYork, ...us }),
      lead({ work_email: 'b@engines.example', phone: '+1 212 736 5001', country: 'Egypt' }),
      lead({ work_email: 'a@engines.example', phone: newYork, ...us }),
    ];
    const orders = [chain, chain.toReversed(), [1, 3, 0, 2].flatMap((at) => chain[at] ?? [])];
    for (const leads of orders) {
      expect(groups(leads)).toEqual([['EG', 'closed', 4]]);
    }
  });

  test('keep their own reasons when none may be sent', () => {
    const facts = { agreement, origins: { work_email: 'finder' } };
    const leads = [lead({ ...ada, ...germany }), lead({ ...ada, ...germany }, facts)];
    expect(groups(leads)).toEqual([
      ['DE', 'no_agreement', 1],
      ['DE', 'found_details', 1],
    ]);
  });

  test('are never sent twice by name', () => {
    const found = { origins: { work_email: 'finder' } };
    const leads = [
      lead({ ...ada, ...us }, found),
      lead({ ...ada, ...us, work_email: 'ada.two@engines.example' }, found),
      lead({ name: 'Ada Lovelace', company: 'Engines', ...us }),
    ];
    const { people, leftOut } = choose(leads, { platform: 'linkedin' });
    expect(people).toHaveLength(1);
    expect(leftOut).toEqual([{ country: 'US', reason: 'same_person', count: 2 }]);
  });
});

describe('do not contact', () => {
  test('leaves a person out completely, and a colleague only loses the phone', () => {
    const leads = [
      lead({ ...ada, ...us, phone: newYork }, { isOptedOut: true }),
      lead({ ...grace, ...us, phone: newYork }, { isPhoneBlocked: true }),
      lead({ name: 'Alan Turing', company: 'Bletchley', ...us, phone: newYork }),
    ];
    const { people, leftOut } = choose(leads);
    expect(people).toMatchObject([{ ...email(grace.work_email), phoneHash: undefined }]);
    expect(leftOut).toEqual([
      { country: 'US', reason: 'do_not_contact', count: 1 },
      { country: 'US', reason: 'same_person', count: 1 },
    ]);
    expect(groups([leads[0], leads[2]].flatMap((one) => one ?? []))).toEqual([
      ['US', 'do_not_contact', 1],
      ['US', 'no_details', 1],
    ]);
  });

  test('comes before every other reason, and a colleague with the same phone stays', () => {
    const leads = [
      lead({ ...ada, country: 'Egypt', phone: newYork }, { isOptedOut: true }),
      lead({ ...grace, ...us, phone: newYork }),
    ];
    expect(sent(leads)).toEqual([email(grace.work_email)]);
    expect(groups(leads)).toEqual([['EG', 'do_not_contact', 1]]);
  });

  test.each([
    ['ada @engines.example', 'ADA@engines.example'],
    ['a.da+shop@gmail.com', 'ada@googlemail.com'],
  ])('holds for every lead with the email of somebody on it, as %s and %s', (known, other) => {
    const leads = [
      lead({ ...us, work_email: known }, { isOptedOut: true }),
      lead({ ...us, name: 'A. Lovelace', company: 'Engines', work_email: other, phone: newYork }),
      lead({ ...us, phone: newYork, name: 'A. Lovelace', company: 'Engines Ltd' }),
    ];
    for (const platform of adPlatforms) {
      expect(groups(leads, { platform })).toEqual([['US', 'do_not_contact', 3]]);
    }
  });

  test('holds for a lead with the name and company of somebody on it and no email', () => {
    const names = { ...us, name: 'Ada Lane', company: 'Acme' };
    const leads = [
      lead({ ...names, linkedin_url: 'linkedin.com/in/ada' }, { isOptedOut: true }),
      lead({ ...names, name: 'ada lane', company: 'Acme Inc.', phone: newYork }),
    ];
    for (const platform of adPlatforms) {
      expect(groups(leads, { platform })).toEqual([['US', 'do_not_contact', 2]]);
    }
    expect(createPeopleChooser(leads).counts.reachable).toBe(0);
  });

  test('holds for a lead with the LinkedIn address of somebody on it, also with another email', () => {
    const address = (path: string) => ({ ...us, linkedin_url: `linkedin.com/in/${path}` });
    const leads = [
      lead({ ...address('ada'), work_email: 'ada@k.example' }, { isOptedOut: true }),
      lead({ ...address('Ada/?trk=x'), work_email: 'ada2@x.example' }),
      lead({ ...us, work_email: 'ada2@x.example', phone: newYork }),
      lead({ ...address('grace'), work_email: grace.work_email }),
    ];
    for (const platform of ['meta', 'google_ads'] as const) {
      expect(sent(leads, { platform })).toEqual([email(grace.work_email)]);
      expect(groups(leads, { platform })).toEqual([['US', 'do_not_contact', 3]]);
    }
    expect(sent(leads)).toEqual(sent(leads.slice(3)));
  });

  test('keeps the name of a namesake with another email from LinkedIn', () => {
    const leads = [
      lead({ ...ada, ...us }, { isOptedOut: true }),
      lead({ ...ada, ...us, work_email: 'ada.two@engines.example' }),
    ];
    expect(sent(leads, { platform: 'linkedin' })).toEqual([email('ada.two@engines.example')]);
    expect(groups(leads, { platform: 'linkedin' })).toEqual([['US', 'do_not_contact', 1]]);
  });
});

describe('who needs a confirmation', () => {
  const confirmed = { answers: new Set<string>(), hasUsNotice: false };

  test('is named only when they then have a way to be sent', () => {
    const leads = [
      lead({ ...ada, ...us }),
      lead({ ...grace, ...germany }, { agreement }),
      lead({ name: 'Alan Turing', ...us }),
      lead({ ...germany, work_email: 'found@engines.example' }),
    ];
    const { people, unconfirmed, leftOut } = choose(leads, { confirmed });
    expect(people).toEqual([]);
    expect(unconfirmed).toMatchObject([
      { waiting: [email(ada.work_email)], country: 'US', hasAgreed: false },
      { waiting: [email(grace.work_email)], country: 'DE', hasAgreed: true },
    ]);
    expect(unconfirmed.map(({ reasons }) => reasons)).toEqual([
      ['not_confirmed'],
      ['not_confirmed'],
    ]);
    expect(leftOut).toEqual([
      { country: 'US', reason: 'not_confirmed', count: 1 },
      { country: 'DE', reason: 'not_confirmed', count: 1 },
      { country: 'US', reason: 'no_details', count: 1 },
      { country: 'DE', reason: 'no_agreement', count: 1 },
    ]);
  });

  test('has the details of every lead that may be sent, each on its own', () => {
    const leads = [
      lead({ ...ada, ...germany, phone: berlin }, { agreement }),
      lead({ ...grace, ...germany, phone: berlin }, { agreement }),
      lead({ ...germany, work_email: 'other@engines.example', phone: berlin }),
    ];
    const both = { name: false, email: true, phone: true };
    const { unconfirmed } = choose(leads, { confirmed, match: both });
    expect(unconfirmed).toHaveLength(1);
    expect(unconfirmed[0]?.waiting).toMatchObject([email(ada.work_email), email(grace.work_email)]);
  });

  test('is nobody once the answer and the notice are given', () => {
    const leads = [lead({ ...ada, ...us }), lead({ ...grace, ...germany }, { agreement })];
    const given = { answers: new Set([how]), hasUsNotice: true };
    const { people, unconfirmed } = choose(leads, { confirmed: given });
    expect([people.length, unconfirmed.length]).toEqual([2, 0]);
  });

  test('counts a person who stays as one sent, and their other leads as the same person', () => {
    const shared = { ...germany, phone: berlin };
    const leads = [
      lead({ ...ada, ...shared }, { agreement }),
      lead({ ...grace, ...shared }),
      lead({ ...ada, ...us, work_email: 'ada@home.example' }),
    ];
    const { unconfirmed, leftOut } = choose(leads, { confirmed });
    const [inGermany] = unconfirmed;
    expect(countAsSent(leftOut, [])).toEqual(leftOut);
    expect(countAsSent(leftOut, inGermany === undefined ? [] : [inGermany])).toEqual([
      { country: 'US', reason: 'not_confirmed', count: 1 },
      { country: 'DE', reason: 'same_person', count: 1 },
    ]);
  });
});

describe('what somebody has to confirm', () => {
  const nobody = { answers: new Set<string>(), hasUsNotice: false };
  const onPaper = { ...agreement, how: 'On paper' };
  const leads = [
    lead({ ...ada, ...us }, { agreement }),
    lead({ ...grace, ...germany, phone: berlin }, { agreement }),
    lead(
      { ...germany, work_email: 'other@engines.example', phone: berlin },
      { agreement: onPaper },
    ),
    lead({ ...germany, work_email: 'no-date@engines.example' }),
    lead(
      { ...germany, work_email: 'found@engines.example' },
      {
        agreement: { ...agreement, how: 'Found' },
        origins: { work_email: 'finder' },
      },
    ),
    lead(
      { ...germany, name: 'Alan Turing' },
      { agreement: { ...agreement, how: 'Nothing to send' } },
    ),
  ];
  const asked = [
    { person: 0, level: 'opt_out', answers: [] },
    { person: 1, level: 'agreement', answers: [how, 'On paper'] },
  ];

  test('comes from the people who go, or who would go with a tick', () => {
    expect(choose(leads).going).toEqual(asked);
    const { going, unconfirmed } = choose(leads, { confirmed: nobody });
    expect(going).toEqual([]);
    expect(unconfirmed).toMatchObject(asked);
    const given = { ...nobody, answers: new Set(['On paper']) };
    const mixed = choose(leads, { confirmed: given });
    expect(mixed.going).toEqual([{ person: 1, level: 'agreement', answers: ['On paper'] }]);
    expect(mixed.unconfirmed).toMatchObject([asked[0]]);
  });

  test.each(adPlatforms)('leaves nobody to confirm once it is ticked (%s)', (platform) => {
    const people = choose(leads, { platform }).going;
    const confirmed = {
      answers: new Set(people.flatMap(({ answers }) => answers)),
      hasUsNotice: people.some(({ level }) => level === 'opt_out'),
    };
    const { leftOut, people: sentPeople } = choose(leads, { platform, confirmed });
    expect(leftOut.map(({ reason }) => reason)).not.toContain('not_confirmed');
    expect(sentPeople).toHaveLength(people.length);
  });
});

describe('the day somebody agreed', () => {
  const ticked = { answers: new Set([how]), hasUsNotice: true };
  const days = (leads: readonly AudienceLead[], audience: Partial<Audience> = {}) =>
    choose(leads, { platform: 'google_ads', confirmed: ticked, ...audience }).people.map(
      ({ agreedOn }) => agreedOn,
    );

  test('goes along for Google only', () => {
    const leads = [lead({ ...ada, ...germany }, { agreement })];
    expect(days(leads)).toEqual(['2026-04-03']);
    for (const platform of ['meta', 'linkedin'] as const) {
      const [person] = choose(leads, { platform, confirmed: ticked }).people;
      expect(person).not.toHaveProperty('agreedOn');
    }
  });

  test('is never claimed because of the notice for the United States', () => {
    const other = { on: '2026-04-03', how: 'On paper' };
    const leads = [
      lead({ ...ada, ...us }),
      lead({ ...grace, ...us }, { agreement: other }),
      lead({ ...us, work_email: 'agreed@engines.example' }, { agreement }),
    ];
    expect(days(leads)).toEqual([undefined, undefined, '2026-04-03']);
    expect(days(leads, { confirmed: 'assumed' })).toEqual([undefined, undefined, undefined]);
  });
});

test('leaves out a lead whose person is not known any more, also with a date', () => {
  const leads = [
    lead({ ...ada, ...us }, { isPersonLost: true }),
    lead({ ...grace, ...germany }, { agreement, isPersonLost: true }),
  ];
  for (const platform of adPlatforms) {
    expect(groups(leads, { platform })).toEqual([[null, 'closed', 2]]);
  }
});

test('uses only the ticked ways', () => {
  const leads = [lead({ ...ada, ...us, phone: newYork }), lead({ ...us, phone: '+12127365001' })];
  const emailOnly = { name: false, email: true, phone: false };
  expect(sent(leads, { match: emailOnly })).toEqual([email(ada.work_email)]);
  expect(groups(leads, { match: emailOnly })).toEqual([['US', 'no_details', 1]]);
});

test('takes the number that was read with the lead, and never reads the text again', () => {
  const read = { ...lead({ ...us, phone: 'not a phone' }), phone: readPhoneDetails(newYork) };
  expect(sent([read])).toEqual([{ phoneHash: hashDetail('12127365000') }]);
  const unread = { ...lead({ ...us, phone: newYork }), phone: null };
  expect(groups([unread])).toEqual([['US', 'no_details', 1]]);
});

test('names no text of a customer in the groups, the largest first', () => {
  const leads = [
    lead({ ...ada, country: 'Call Ada' }),
    lead({ ...grace, country: 'Egypt' }),
    lead({ work_email: 'c@x.example', country: 'مصر' }),
  ];
  expect(groups(leads)).toEqual([
    ['EG', 'closed', 2],
    [null, 'no_agreement', 1],
  ]);
});

test('counts the details of the leads that may be contacted', () => {
  const { counts } = createPeopleChooser([
    lead(ada),
    lead({ ...ada, work_email: 'ADA@engines.example ' }),
    lead({ name: 'Alan Turing', company: 'Bletchley' }),
    lead({ name: 'Cher', company: 'Songs', phone: '030 901820', country: 'Germany' }),
    lead({ phone: '123' }),
    lead(grace, { isOptedOut: true }),
  ]);
  expect(counts).toEqual({
    reachable: 5,
    withNameAndCompany: 3,
    withEmail: 2,
    withPhone: 1,
  });
});

test('says for a list of nobody that nobody is sent', () => {
  expect(choose([])).toEqual({
    ...{ people: [], going: [], unconfirmed: [], leadCount: 0, leftOut: [] },
  });
});
