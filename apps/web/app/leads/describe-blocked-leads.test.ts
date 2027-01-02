import { expect, test } from 'vitest';
import { describeBlockedLeads } from './describe-blocked-leads.ts';

const moments = { now: new Date('2027-01-02T12:00:00Z'), timeZone: 'Europe/Berlin' };
const facts = { count: 1, leadCount: 1, listName: 'Buyers', moments, words: 'Ada Moss' };
const toPlatforms =
  'We take them out of your audiences within a day. You also have to ask each ad platform to delete their details.';
const letter =
  'On 2 January 2027 we removed people from the customer list audience [name] in the ad account [number], because they withdrew their agreement. Please delete every copy of their contact details that you still hold, and confirm this in writing.';

test('after do not contact, says what the ad platforms still have to be asked', () => {
  expect(describeBlockedLeads(facts)).toEqual({
    tone: 'plain',
    title: 'Ada Moss will not be contacted',
    text: `Buyers keeps the lead. Workflows and ads leave it out. ${toPlatforms}`,
    copy: { words: 'Copy the text', text: letter },
  });
  expect(describeBlockedLeads({ ...facts, count: 4, leadCount: 3, words: '4 leads' })).toEqual({
    tone: 'plain',
    title: '3 leads will not be contacted',
    text: `Buyers keeps the leads. Workflows and ads leave them out. ${toPlatforms}`,
    copy: { words: 'Copy the text', text: letter },
  });
});

test('has nothing to ask when nobody was added', () => {
  expect(describeBlockedLeads({ ...facts, leadCount: 0 })).toEqual({
    tone: 'failed',
    title: 'Nobody was added to do not contact',
    text: 'A lead needs an email, a LinkedIn URL, or a name and a company.',
  });
});
