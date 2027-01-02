import { describeDeletionRequest } from '@swift-wing/shared';
import { describeTomorrow } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount } from '../format-count.ts';
import type { PageNotice } from './list-context.tsx';

type BlockedLeads = {
  count: number;
  leadCount: number;
  listName: string;
  moments: Moments;
  words: string;
};

const askPlatforms =
  'We take them out of your audiences within a day. You also have to ask each ad platform to delete their details. Send them this text from tomorrow on.';

export function describeBlockedLeads({
  count,
  leadCount,
  listName,
  moments,
  words,
}: BlockedLeads): PageNotice {
  if (leadCount === 0) {
    return {
      tone: 'failed',
      title: 'Nobody was added to do not contact',
      text: 'A lead needs an email, a LinkedIn URL, or a name and a company.',
    };
  }
  const isOne = count === 1;
  const keeps = `${listName} keeps the lead${isOne ? '' : 's'}.`;
  const leavesOut = `Workflows and ads leave ${isOne ? 'it' : 'them'} out.`;
  return {
    tone: 'plain',
    title: `${isOne ? words : formatCount(leadCount, 'lead')} will not be contacted`,
    text: `${keeps} ${leavesOut} ${askPlatforms}`,
    copy: {
      words: 'Copy the text',
      text: describeDeletionRequest(describeTomorrow(moments)),
    },
  };
}
