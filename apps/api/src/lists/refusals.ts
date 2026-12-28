import { formatCreditCount, maximumListLeads, microsPerCredit } from '@swift-wing/shared';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';

const count = new Intl.NumberFormat('en-US');
const idSchema = z.uuid().toLowerCase();
const fullList = `A list holds at most ${count.format(maximumListLeads)} leads.`;

type Refusal =
  | {
      status:
        | 'not_found'
        | 'other_workspace'
        | 'live_list'
        | 'already_adding'
        | 'too_many'
        | 'list_full'
        | 'columns_changed';
    }
  | { status: 'no_room'; room: number }
  | { status: 'not_enough_credits'; leftMicros: number };

const refusals: Record<Exclude<Refusal['status'], 'no_room' | 'not_enough_credits'>, HttpError> = {
  not_found: new HttpError(404, 'This list does not exist.'),
  other_workspace: new HttpError(400, 'The request is not valid.'),
  live_list: new HttpError(
    409,
    'This list keeps itself up to date. Add leads to the lists it is made from.',
    { code: 'live_list' },
  ),
  already_adding: new HttpError(
    409,
    'Leads are still being added to this list. Wait until that is done.',
    { code: 'already_adding' },
  ),
  too_many: new HttpError(422, `${fullList} Add a rule.`),
  list_full: new HttpError(422, `This list is full. ${fullList}`),
  columns_changed: new HttpError(400, 'The list changed after the check. Choose the file again.'),
};

export function describeRefusal(refusal: Refusal, added: 'companies' | 'people' = 'people') {
  if (refusal.status === 'no_room') {
    const leads = refusal.room === 1 ? '1 more lead' : `${count.format(refusal.room)} more leads`;
    return new HttpError(422, `This list has room for ${leads}. Split the file into smaller ones.`);
  }
  if (refusal.status === 'not_enough_credits') {
    const left = formatCreditCount(
      Math.floor(refusal.leftMicros / microsPerCredit) * microsPerCredit,
    );
    return new HttpError(
      409,
      `You have ${left} ${left === '1' ? 'credit' : 'credits'} left. Add fewer ${added}, or get more credits.`,
      { code: 'not_enough_credits' },
    );
  }
  return refusals[refusal.status];
}

export function requireList<Value>(value: Value | undefined) {
  if (value === undefined) {
    throw describeRefusal({ status: 'not_found' });
  }
  return value;
}

export function readListId(value: unknown) {
  return requireList(idSchema.safeParse(value).data);
}
