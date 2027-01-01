import { listRuledOutTechnologies } from '@swift-wing/shared';
import type {
  CheckSite,
  SitePace,
  TechnologySlug,
  ToolSlug,
  WebsiteState,
} from '@swift-wing/shared';

export type SampleStore = {
  domain: string;
  title: string;
  sourceCountry: string | null;
  countryHint: string | null;
  rawPhones: readonly string[];
  rawEmails: readonly string[];
  phone: string | null;
  email: string | null;
  links: readonly string[];
  technologies: readonly TechnologySlug[];
  productCount: number | null;
  state: WebsiteState;
};

const words = (text: string) => text.split(' ');

const things = [
  ['rose', 'الورد', 'Rose'],
  ['oud', 'العود', 'Oud'],
  ['coffee', 'القهوة', 'Coffee'],
  ['palm', 'النخيل', 'Palm'],
  ['pearl', 'اللؤلؤ', 'Pearl'],
  ['jasmine', 'الياسمين', 'Jasmine'],
  ['abaya', 'العبايات', 'Abaya'],
  ['honey', 'العسل', 'Honey'],
  ['dates', 'التمور', 'Dates'],
  ['toys', 'الألعاب', 'Toys'],
  ['gifts', 'الهدايا', 'Gifts'],
  ['sport', 'الرياضة', 'Sport'],
  ['books', 'الكتب', 'Books'],
  ['kids', 'الأطفال', 'Kids'],
  ['spices', 'البهارات', 'Spices'],
  ['lamps', 'المصابيح', 'Lamps'],
  ['watches', 'الساعات', 'Watches'],
  ['camping', 'التخييم', 'Camping'],
  ['silk', 'الحرير', 'Silk'],
  ['garden', 'الحديقة', 'Garden'],
] as const;
const styles = [
  ['golden', 'الذهبي', 'Golden'],
  ['royal', 'الملكي', 'Royal'],
  ['modern', 'الحديث', 'Modern'],
  ['quiet', 'الهادئ', 'Quiet'],
  ['northern', 'الشمالي', 'Northern'],
  ['bright', 'المضيء', 'Bright'],
  ['little', 'الصغير', 'Little'],
  ['first', 'الأول', 'First'],
  ['green', 'الأخضر', 'Green'],
  ['seventh', 'السابع', 'Seventh'],
  ['happy', 'السعيد', 'Happy'],
  ['noble', 'النبيل', 'Noble'],
  ['desert', 'الصحراوي', 'Desert'],
  ['coastal', 'الساحلي', 'Coastal'],
  ['classic', 'الكلاسيكي', 'Classic'],
  ['rare', 'النادر', 'Rare'],
  ['simple', 'البسيط', 'Simple'],
  ['warm', 'الدافئ', 'Warm'],
  ['silver', 'الفضي', 'Silver'],
  ['urban', 'الحضري', 'Urban'],
  ['pure', 'النقي', 'Pure'],
  ['grand', 'الكبير', 'Grand'],
  ['swift', 'السريع', 'Swift'],
  ['tidy', 'الأنيق', 'Tidy'],
  ['new', 'الجديد', 'New'],
  ['calm', 'الساكن', 'Calm'],
] as const;
const homes = words('SA SA SA AE SA KW SA SA QA SA EG SA SA BH SA AE SA OM SA SA MA SA SA');
const unknownCountry = 'WW';
const storeCount = things.length * styles.length;
const dayMs = 24 * 60 * 60 * 1000;

function pick<Item>(items: readonly Item[], index: number): Item {
  const item = items[index % items.length];
  if (item === undefined) {
    throw new Error('A sample word list is empty.');
  }
  return item;
}

function readTechnologies(index: number): TechnologySlug[] {
  const place = index % 20;
  if (place < 11) {
    const added: readonly (readonly TechnologySlug[])[] = [
      ['tabby', 'tamara'],
      [],
      ['tabby'],
      ['tabby', 'tamara', 'mispay'],
      ['tamara'],
      [],
      ['mispay'],
    ];
    return ['salla', ...pick(added, index)];
  }
  if (place < 16) {
    return index % 3 === 0 ? ['zid', 'moyasar'] : ['zid'];
  }
  if (place < 18) {
    return index % 40 === 16 ? ['shopify', 'tabby'] : ['shopify'];
  }
  return place === 18 ? ['woocommerce', 'moyasar'] : ['opencart'];
}

function readTitle(index: number) {
  const [, arabicThing, thing] = pick(things, index);
  const [, arabicStyle, style] = pick(styles, Math.floor(index / things.length));
  const arabic = `متجر ${arabicThing} ${arabicStyle}`;
  const english = `${style} ${thing}`;
  const titles = [
    arabic,
    `${arabic} | توصيل سريع`,
    english,
    `${english} - Free delivery`,
    `الرئيسية | ${arabic}`,
    `${arabic} – أفضل الأسعار`,
    `${english} | Home`,
  ];
  return index % 97 === 96 ? 'الرئيسية' : pick(titles, index);
}

function readPhone(country: string, index: number) {
  const last = String(101 + (index % 99));
  const starts: Readonly<Partial<Record<string, string>>> = {
    SA: '+966500000',
    AE: '+971500000',
    KW: '+96550000',
    QA: '+97433000',
    BH: '+97336000',
    OM: '+96892000',
    EG: '+201001000',
    MA: '+212600000',
  };
  return `${starts[country] ?? '+966500000'}${last}`;
}

function writePhone(phone: string, index: number) {
  return pick([phone, phone.replace('+', '00'), phone.slice(1)], index);
}

function countProducts(index: number) {
  return readTechnologies(index).includes('woocommerce')
    ? pick([48, 2, 130, 0], Math.floor(index / 20))
    : null;
}

function chooseState(index: number): WebsiteState {
  if (index % 11 === 10) {
    return 'gone';
  }
  return index % 23 === 22 ? 'blocked' : 'live';
}

function describeContacts(domain: string, country: string, index: number) {
  const phone = index % 3 === 0 ? null : readPhone(country, index);
  const email = index % 5 < 2 ? `hello@${domain}` : null;
  const placeholders = index % 17 === 0 ? ['966123456789'] : [];
  const isPhoneListed = phone !== null && index % 2 === 1;
  const isEmailListed = email !== null && index % 10 !== 0;
  return {
    phone,
    email,
    rawPhones: isPhoneListed ? [...placeholders, writePhone(phone, index)] : placeholders,
    rawEmails: isEmailListed ? ['support@salla.sa', email] : [],
  };
}

function buildStore(index: number): SampleStore {
  const [thing] = pick(things, index);
  const [style] = pick(styles, Math.floor(index / things.length));
  const domain = `${style}-${thing}.example`;
  const country = pick(homes, index);
  const isKnown = index % 4 === 0;
  return {
    ...describeContacts(domain, country, index),
    domain,
    title: readTitle(index),
    sourceCountry: isKnown ? country : pick([null, null, unknownCountry], index),
    countryHint: isKnown || index % 6 === 5 ? country : null,
    links: index % 4 === 1 ? [`https://www.instagram.com/${style}.${thing}.example`] : [],
    technologies: readTechnologies(index),
    productCount: countProducts(index),
    state: chooseState(index),
  };
}

function repeatStore(store: SampleStore): SampleStore {
  return { ...store, domain: `www.${store.domain}` };
}

const uniqueStores = Array.from({ length: storeCount }, (_, index) => buildStore(index));

const slowStores = uniqueStores.slice(0, 40).map((store, index): SampleStore => {
  const domain = `slow-${store.domain}`;
  const country = pick(['MA', 'SA', 'AE', 'MA'], index);
  return {
    ...describeContacts(domain, country, index),
    domain,
    title: readTitle(index),
    sourceCountry: country,
    countryHint: country,
    links: [],
    technologies: ['youcan'],
    productCount: null,
    state: 'live',
  };
});

const storeepStores = uniqueStores.slice(40, 64).map((store, index): SampleStore => {
  const domain = `souq-${store.domain}`;
  const country = pick(['EG', 'SA', 'AE'], index);
  return {
    ...describeContacts(domain, country, index),
    domain,
    title: readTitle(index + 40),
    sourceCountry: index % 3 === 2 ? null : country,
    countryHint: country,
    links: [],
    technologies: ['storeep'],
    productCount: null,
    state: 'live',
  };
});

export const sampleStores: readonly SampleStore[] = [
  ...uniqueStores.flatMap((store, index) =>
    index % 50 === 7 ? [store, repeatStore(store)] : [store],
  ),
  ...slowStores,
  ...storeepStores,
];

const storesByDomain = new Map(sampleStores.map((store) => [store.domain, store]));

const unread = {
  technologies: [],
  missingTechnologies: [],
  countryHint: null,
  emails: [],
  phones: [],
  whatsapp: null,
  instagram: null,
  tiktok: null,
  snapchat: null,
  commercialRegistration: null,
  productCount: null,
};

const toolSets: readonly (readonly ToolSlug[])[] = [
  ['meta_pixel', 'snap_pixel', 'google_analytics'],
  ['meta_pixel', 'hubspot', 'zapier'],
  [],
  ['tiktok_pixel', 'zoho', 'google_workspace'],
  ['google_ads', 'clay'],
];

function readTools({ domain }: SampleStore) {
  return pick(toolSets, domain.length);
}

function readStore(store: SampleStore) {
  const { countryHint, email, links, phone, productCount, technologies } = store;
  return {
    technologies,
    tools: readTools(store),
    missingTechnologies: listRuledOutTechnologies({ match: 'all', technologies }),
    countryHint,
    emails: email === null ? [] : [email],
    phones: phone === null ? [] : [phone],
    whatsapp: phone,
    instagram: links[0] ?? null,
    tiktok: links[0]?.replace('instagram.com/', 'tiktok.com/@') ?? null,
    snapchat: null,
    productCount,
    commercialRegistration: phone === null ? null : `1010${phone.slice(-6)}`,
  };
}

const answersBeforePause = 5;
const samplePauseMs = 10_000;

export function createSampleSiteCheck(now: () => Date, pace?: SitePace): CheckSite {
  let answersLeft = answersBeforePause;

  async function takeTurn(network: string, { claim, noteAnswer, notePause }: SitePace) {
    const turn = await claim(network);
    const missed = { state: 'waiting' as const, network, wasRefused: false };
    if (!turn.isMine) {
      const { isPaused, waitMs } = turn;
      return { ...missed, isPaused, waitMs, hasAnsweredOthers: false };
    }
    if (answersLeft === 0) {
      answersLeft = answersBeforePause;
      const paused = await notePause(network, samplePauseMs);
      return { ...missed, ...paused, wasRefused: true, isPaused: true };
    }
    answersLeft -= 1;
    await noteAnswer(network);
    return undefined;
  }

  return async (domain) => {
    const store = storesByDomain.get(domain);
    const network = store?.technologies.find((slug) => slug === 'youcan');
    const wait =
      network === undefined || pace === undefined ? undefined : await takeTurn(network, pace);
    const { state } = store ?? { state: 'blocked' as const };
    const found = store !== undefined && state === 'live' ? readStore(store) : unread;
    return (
      wait ?? {
        ...{ ...found, state, checkedAt: now() },
        ...(network === undefined ? {} : { network }),
      }
    );
  };
}

export function readLastVisit(index: number, now: Date) {
  const daysAgo = index % 13 === 12 ? 700 : 1 + (index % 25);
  const day = new Date(now.getTime() - daysAgo * dayMs).toISOString().slice(0, 10);
  return `${day} 09:00:00 +00:00`;
}
