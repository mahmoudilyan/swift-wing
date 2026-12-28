import { findNextCredits, readSituation } from '@swift-wing/billing';
import type { Plans } from '@swift-wing/billing';
import { listLowCredits, recordNotice } from '@swift-wing/database';
import type { AreaContext } from '../areas/area-activities.ts';

const fewCredits = 1000;
const microsPerCredit = 1000;
const count = new Intl.NumberFormat('en-US');
const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' });
const dayAndMonth = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

function describeLeft(credits: number) {
  return credits === 1 ? '1 credit is left' : `${count.format(credits)} credits are left`;
}

export async function recordLowCredits(
  { database, now }: Pick<AreaContext, 'database' | 'now'>,
  plans: Plans,
): Promise<void> {
  const low = await listLowCredits(database, {
    at: now(),
    belowMicros: fewCredits * microsPerCredit,
  });
  for (const { allowanceMicros, leftMicros, month, workspaceId } of low) {
    const situation = await readSituation({ database, now, plans }, workspaceId);
    const left = Math.max(0, Math.floor(leftMicros / microsPerCredit));
    const next = findNextCredits(situation, plans) ?? 0;
    await recordNotice(database, {
      workspaceId,
      kind: 'low_credits',
      key: `credits:${month}:${allowanceMicros}`,
      subject: `Fewer than ${count.format(fewCredits)} credits left`,
      text: `${describeLeft(left)} for ${monthName.format(new Date(month))}. ${count.format(next)} more arrive on ${dayAndMonth.format(new Date(situation.renewsOn))}.`,
      path: '/settings/plan',
    });
  }
}
