import { expect, test } from 'vitest';
import { countCredits, findAnsweringSource, sampleLeads } from './sample-leads.ts';

test('a sample lead costs the sum of the sources it asked', () => {
  expect(sampleLeads.map(({ attempts }) => countCredits(attempts))).toEqual([5, 2, 9, 5, 9, 2]);
});

test('names the source that answered', () => {
  expect(sampleLeads.map(({ attempts }) => findAnsweringSource(attempts))).toEqual([
    'Second source',
    'First source',
    'Nobody',
    'Second source',
    'Third source',
    'First source',
  ]);
});

test('only a lead with a match has an email', () => {
  for (const { attempts, email } of sampleLeads) {
    expect(email !== null).toBe(attempts.includes('matched'));
  }
});

test('nothing is asked after a match', () => {
  for (const { attempts } of sampleLeads) {
    expect(attempts.join(' ')).toMatch(/^(missed ?)*(matched)?( skipped)*$/);
  }
});
