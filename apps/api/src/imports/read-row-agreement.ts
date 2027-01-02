import type { ImportRow, ImportTarget } from '@swift-wing/database';
import { readAgreementAnswer, readAgreementDate } from '@swift-wing/shared';
import type { LeadField } from '@swift-wing/shared';
import type { RowAgreement } from './choose-agreement.ts';

type AgreementCells = Pick<ImportRow, 'dateProblem' | 'withdrawal'> & { cells: string[] };

export function findField(targets: readonly ImportTarget[], field: LeadField) {
  return targets.findIndex((target) => target.kind === 'field' && target.field === field);
}

export function createAgreementReader(
  targets: readonly ImportTarget[],
  { how, order, refuses, findWithdrawal }: RowAgreement,
) {
  const now = new Date();
  const dateAt = findField(targets, 'agreed_to_ads_on');
  const answerAt = findField(targets, 'ads_agreement');

  function readDated(cells: readonly string[], values: readonly string[]) {
    const date = readAgreementDate(cells[dateAt] ?? '', { order, now });
    const day = 'on' in date ? date.on : null;
    const answer = readAgreementAnswer(cells[answerAt] ?? '') ?? how;
    const withdrawal = findWithdrawal(values, day);
    if (withdrawal !== undefined || refuses(values, day)) {
      return { problem: 'refused' as const, withdrawal };
    }
    if (day === null) {
      return { problem: cells[dateAt] === '' ? undefined : ('unread' as const) };
    }
    return answer === null ? { problem: 'unanswered' as const } : { day, answer };
  }

  return (read: readonly string[], values: readonly string[]): AgreementCells => {
    const cells = [...read];
    if (dateAt === -1) {
      const dateProblem = refuses(values, null) ? 'refused' : undefined;
      return { cells, dateProblem, withdrawal: findWithdrawal(values, null) };
    }
    const { answer, day, problem, withdrawal } = readDated(cells, values);
    cells[dateAt] = day ?? '';
    if (answer !== undefined) {
      cells[answerAt] = answer;
    }
    return { cells, dateProblem: problem, withdrawal };
  };
}
