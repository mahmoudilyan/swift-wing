import type { ImportTarget } from '@swift-wing/database';
import { readAgreementAnswer, readAgreementDate } from '@swift-wing/shared';
import type { LeadField } from '@swift-wing/shared';
import type { RowAgreement } from './choose-agreement.ts';

type AgreementCells = { cells: string[]; isDateUnread: boolean };

export function findField(targets: readonly ImportTarget[], field: LeadField) {
  return targets.findIndex((target) => target.kind === 'field' && target.field === field);
}

export function createAgreementReader(
  targets: readonly ImportTarget[],
  { how, order }: RowAgreement,
) {
  const now = new Date();
  const dateAt = findField(targets, 'agreed_to_ads_on');
  const answerAt = findField(targets, 'ads_agreement');

  return (read: readonly string[]): AgreementCells => {
    const cells = [...read];
    const text = cells[dateAt] ?? '';
    if (text === '') {
      return { cells, isDateUnread: false };
    }
    const day = readAgreementDate(text, { order, now });
    const answer = readAgreementAnswer(cells[answerAt] ?? '') ?? how;
    cells[dateAt] = '';
    if ('on' in day && answer !== null) {
      cells[dateAt] = day.on;
      cells[answerAt] = answer;
    }
    return { cells, isDateUnread: !('on' in day) };
  };
}
