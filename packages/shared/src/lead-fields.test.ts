import { expect, test } from 'vitest';
import {
  columnOutputs,
  findColumnOfOutput,
  findOutputField,
  leadFieldLabels,
  leadFields,
  lookupOutputFields,
} from './lead-fields.ts';
import { originFields } from './detail-origins.ts';

const agreement: readonly string[] = ['agreed_to_ads_on', 'ads_agreement'];

test('a lead has the day when a person agreed to ads, and how', () => {
  expect(leadFields.slice(-2)).toEqual(agreement);
  expect(leadFieldLabels.agreed_to_ads_on).toBe('Agreed to ads on');
  expect(leadFieldLabels.ads_agreement).toBe('How they agreed to ads');
});

test('no lookup and no website column can fill the agreement, also not by its name', () => {
  const own = [
    { field: 'agreed_to_ads_on', name: 'Agreed to ads on' },
    { field: null, name: 'How they agreed to ads' },
  ] as const;

  expect(columnOutputs.filter((output) => agreement.includes(findOutputField(output)))).toEqual([]);
  expect(columnOutputs.filter((output) => findColumnOfOutput(own, output))).toEqual([]);
  expect(Object.values(lookupOutputFields).filter((field) => agreement.includes(field))).toEqual(
    [],
  );
});

test('the agreement is the word of the customer, and has no origin', () => {
  expect(originFields.filter((field) => agreement.includes(field))).toEqual([]);
});
