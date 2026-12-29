import { expect, test } from 'vitest';
import {
  chooseCompanyNames,
  chooseNewsCountry,
  isFundingHeadline,
  withoutPublisher,
} from './funding-news.ts';

test.each([
  ['Tamara', 'Tamara secures USD 400 million in financing from MUFG, Standard Chartered'],
  ['Ziina', "UAE's Ziina raises $52 million in Series B funding round"],
  ['Sarwa', 'UAE fintech Sarwa secures $40m in Series C funding round'],
  ['Sarwa', 'Sarwa, a Dubai-based investment platform, has raised $40m'],
  ['Sarwa LLC', 'Sarwa closes Series C round led by Mubadala'],
  ['Sarwa', 'Mubadala leads $40m round in UAE fintech Sarwa'],
  ['Sarwa', "Inside Sarwa's $40 million Series C"],
  ['Sarwa', 'Mubadala backs Sarwa with $40m'],
  ['Sarwa', 'Sarwa raises SAR35M'],
  ['Sarwa', 'Sarwa raises SR150 million'],
  ['Sarwa', 'Sarwa raises SAR150mn in Series B'],
  ['Ziina', 'Ziina lands $52m to seize SME finance from banks'],
  ['Tamara', 'Tamara Lands $400M as Africa, Mideast Raise $552.6M'],
  ['Sarwa', "Trading Firm Sarwa's New Funding Round Draws Portage and Tencent"],
  ['Sarwa', 'Sarwa secures $40m from Portage and Tencent'],
  ['Sarwa', 'Sarwa bags over $40m led by Portage'],
  ['Sarwa', 'Sarwa lands $40m from the Public Investment Fund'],
  ['Sarwa', 'Sarwa closes $40m'],
  ['Al-Noor Foods', 'Al Noor Foods raises €10m'],
  ['زينة', 'زينة الإماراتية تجمع 52 مليون دولار في جولة تمويل'],
  ['تمارا', 'تمارا تحصل على تمويل بقيمة 400 مليون دولار'],
  ['سروة', 'أغلقت سروة جولة استثمارية بقيادة مبادلة'],
  ['سروة', 'جمعت شركة سروة 40 مليون دولار بمشاركة مبادلة'],
  ['سروة', 'سروة تخطط للتوسع بعد جمع 40 مليون دولار'],
  ['شركة نور', 'إغلاق جولة تمويلية لنور بقيمة ١٠ ملايين ريال'],
])('news about %s that raised money: %s', (name, title) => {
  expect(isFundingHeadline(title, chooseCompanyNames('x.y.example', [name]))).toBe(true);
});

test.each([
  [
    'sarwa.co',
    'Sarwa Digital Wealth (Capital) Limited',
    'UAE fintech Sarwa secures $40m in Series C funding round',
  ],
  [
    'tamara.co',
    'Tamara | تمارا',
    'Tamara secures USD 400 million in financing from MUFG, Standard Chartered',
  ],
  ['tamara.co', 'Tamara | تمارا', 'تمارا تحصل على تمويل بقيمة 400 مليون دولار'],
  ['ziina.com', 'Ziina Payment LLC', "UAE's Ziina raises $52 million in Series B funding round"],
  ['careem.com', 'Careem Networks FZ-LLC', 'Careem raises $200 million in funding'],
])('finds the news of %s, which the list calls %s: %s', (domain, name, title) => {
  expect(isFundingHeadline(title, chooseCompanyNames(domain, [name]))).toBe(true);
});

test.each([
  ['Careem', 'Careem - 2026 Funding Rounds & List of Investors'],
  ['Rain', 'Heavy rain raises flood risk in western Oregon'],
  ['talabat', 'talabat raises 2026 outlook again'],
  ['talabat', 'talabat raises yearly sales guidance to $9 billion'],
  ['Foodics', 'Foodics invests in Funding Souq to expand restaurant financing'],
  ['Noon', 'Noon Business Lunch 12/28/26: Markets, weather and Chicago startup funding'],
  ['Nana', "Nana Patekar's Death, Raises Concerns"],
  ['Noon', 'After $1 billion in exits, Ofer Ben-Noon returns with record $150 million Seed round'],
  ['Sarwa', 'Sarwa in talks to raise $40m'],
  ['Sarwa', 'Sarwa wins $40m contract with the ministry'],
  ['Sarwa', 'Sarwa secures license in Saudi Arabia'],
  ['Sarwa', 'Ziina raises $52 million, says a rival of Sarwa'],
  ['Rain', 'Rain Carbon raises $50 million'],
  ['Sarwa', 'Sarwa secures $40m order from the ministry'],
  ['Sarwa', 'Sarwa closes $40m fund'],
  ['Sarwa', 'Sarwa closes $40m for its second fund'],
  ['Sarwa', 'Sarwa lands $40m from the sale of its office'],
  ['Sarwa', 'Sarwa bags $40m in sales'],
  ['Sarwa', 'Sarwa closes the year with $40m'],
  ['سروة', 'سروة تطلق خدمة تمويل جديدة'],
  ['سروة', 'زينة تجمع 52 مليون دولار بمشاركة سروة'],
  ['سروة', 'زينة تجمع 52 مليون دولار بقيادة مبادلة وسروة'],
  ['سروة', 'زينة تحصل على تمويل من سروة بقيمة 52 مليون دولار'],
  ['سروة', 'بمشاركة سروة زينة تجمع 52 مليون دولار'],
  ['سروة', 'سروة تعتزم جمع 40 مليون دولار'],
  ['سروة', 'تسعى سروة إلى جمع 40 مليون دولار'],
  ['سروة', 'سروة تخطط لإغلاق جولة تمويل بقيمة 40 مليون دولار'],
  ['سروة', 'سروة تدرس جمع 40 مليون دولار'],
])('no news that %s raised money: %s', (name, title) => {
  expect(isFundingHeadline(title, chooseCompanyNames('x.y.example', [name]))).toBe(false);
});

test('leaves out the publisher that Google puts behind a headline', () => {
  expect(withoutPublisher('Sarwa raises $40m - Zawya', 'Zawya')).toBe('Sarwa raises $40m');
  expect(withoutPublisher('Sarwa raises $40m', 'Zawya')).toBe('Sarwa raises $40m');
});

test('looks for a company by its names in the lists and by its address', () => {
  expect(chooseCompanyNames('sarwa.co', ['Sarwa LLC', 'sarwa', 'سروة', 'Other'])).toEqual([
    'Sarwa',
    'سروة',
    'Other',
  ]);
  expect(chooseCompanyNames('sarwa.co', ['شركة سروة'])).toEqual(['سروة', 'sarwa']);
  expect(chooseCompanyNames('sarwa.com.sa', ['', 'sarwa.com.sa', '"'])).toEqual(['sarwa']);
  expect(chooseCompanyNames('rose.zid.store', [])).toEqual([]);
  expect(chooseCompanyNames('sarwa.co', ['Sarwa" OR "Ziina'])).toEqual(['Sarwa OR Ziina', 'sarwa']);
});

test('never drops the name of the address, however many names the lists use', () => {
  const listed = Array.from({ length: 20 }, (_, index) => `Wrong ${String(index)}`);
  const names = chooseCompanyNames('sarwa.co', listed);
  expect(names).toHaveLength(6);
  expect(names.at(-1)).toBe('sarwa');
});

test.each([
  ['Sarwa Digital Wealth (Capital) Limited', ['Sarwa Digital Wealth']],
  ['Tamara | تمارا', ['Tamara', 'تمارا']],
  ['Tamara/تمارا', ['Tamara', 'تمارا']],
  ['تمارا Tamara', ['Tamara', 'تمارا']],
  ['شركة تمارا (Tamara) LLC', ['تمارا', 'Tamara']],
  ['Noor - Riyadh', ['Noor']],
  ['Al-Noor Foods', ['Al-Noor Foods']],
  ['Maersk A/S', ['Maersk']],
  ['مطعم 2030', ['مطعم 2030']],
  ['Careem Networks FZ-LLC', ['Careem Networks']],
  ['Noor Trading W.L.L.', ['Noor Trading']],
  ['Noor FZCO', ['Noor']],
  ['Noor Co., Ltd.', ['Noor']],
])('reads the names in %s', (listed, names) => {
  expect(chooseCompanyNames('x.y.example', [listed])).toEqual(names);
});

test('news in Arabic is for companies in Arab countries', () => {
  expect(chooseNewsCountry('noor.com', ['Saudi Arabia', 'Germany'])).toBe('SA');
  expect(chooseNewsCountry('noor.com', ['somewhere', 'Kuwait'])).toBe('KW');
  expect(chooseNewsCountry('noor.com.eg', [])).toBe('EG');
  expect(chooseNewsCountry('noor.ae', ['Germany'])).toBeNull();
  expect(chooseNewsCountry('noor.com', [])).toBeNull();
});
