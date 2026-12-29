import { reserveSourceCall, settleSourceCall } from '@swift-wing/database';
import type { AreaContext } from '../areas/area-activities.ts';

type BudgetContext = Pick<AreaContext, 'database' | 'log' | 'now' | 'signalDailyLimitMicros'>;
export type SourceQuestion = { source: string; micros: number };
export type PaidAnswer<Answer> = { answer: Answer; costMicros: number | null };
export type AskedSource<Answer> =
  { status: 'answered'; answer: Answer } | { status: 'limit_reached' };

export function createSourceBudget(context: BudgetContext) {
  const { database, log, now, signalDailyLimitMicros: limitMicros } = context;

  async function askSource<Answer>(
    { micros, source }: SourceQuestion,
    ask: () => Promise<PaidAnswer<Answer>>,
  ): Promise<AskedSource<Answer>> {
    const reserved = await reserveSourceCall(database, { source, micros, limitMicros, at: now() });
    if (reserved.status === 'limit_reached') {
      const { isFirst, spentMicros } = reserved;
      if (isFirst) {
        log(
          'warn',
          'Checks of signals stopped until tomorrow, because the limit of the day is reached',
          { source, spentMicros, limitMicros },
        );
      }
      return { status: 'limit_reached' };
    }
    const { callId } = reserved;
    const { answer, costMicros } = await ask().catch(async (error: unknown) => {
      await settleSourceCall(database, { callId, costMicros: null, at: now() });
      throw error;
    });
    await settleSourceCall(database, { callId, costMicros, at: now() });
    return { status: 'answered', answer };
  }

  return { askSource };
}
