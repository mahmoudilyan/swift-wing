import type { ImportRow, ImportTarget } from '@swift-wing/database';
import { readAgreementAnswer, readAgreementDate } from '@swift-wing/shared';
import type { LeadField } from '@swift-wing/shared';
import type { RowAgreement } from './choose-agreement.ts';

type AgreementCells = { cells: string[]; dateProblem: ImportRow['dateProblem'] };

export function findField(targets: readonly ImportTarget[], field: LeadField) {
  return targets.findIndex((target) => target.kind === 'field' && target.field === field);
}

export function createAgreementReader(
  targets: readonly ImportTarget[],
  { how, order, refuses }: RowAgreement,
) {
  const now = new Date();
  const dateAt = findField(targets, 'agreed_to_ads_on');
  const answerAt = findField(targets, 'ads_agreement');

  return (read: readonly string[], values: readonly string[]): AgreementCells => {
    const cells = [...read];
    if (dateAt === -1) {
      return { cells, dateProblem: undefined };
    }
    const text = cells[dateAt] ?? '';
    const day = readAgreementDate(text, { order, now });
    const answer = readAgreementAnswer(cells[answerAt] ?? '') ?? how;
    cells[dateAt] = '';
    if (refuses(values, 'on' in day ? day.on : null)) {
      return { cells, dateProblem: 'refused' };
    }
    if (!('on' in day)) {
      return { cells, dateProblem: text === '' ? undefined : 'unread' };
    }
    if (answer === null) {
      return { cells, dateProblem: 'unanswered' };
    }
    cells[dateAt] = day.on;
    cells[answerAt] = answer;
    return { cells, dateProblem: undefined };
  };
}
