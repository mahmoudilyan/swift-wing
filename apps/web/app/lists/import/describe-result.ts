import type { ImportResult } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../../format-count.ts';

function describeTitle(importedCount: number) {
  return importedCount === 0
    ? 'No leads imported'
    : `${formatCount(importedCount, 'lead')} imported`;
}

function describeNote({ canDownload, fileName, importedCount, rejectedCount }: ImportResult) {
  if (rejectedCount === 0) {
    return `Every row in ${fileName} was imported.`;
  }
  const rows = formatCount(importedCount + rejectedCount, 'row');
  const verb = rejectedCount === 1 ? 'was' : 'were';
  const note = `${formatNumber(rejectedCount)} of the ${rows} in ${fileName} ${verb} left out.`;
  return canDownload ? note : `${note} They can no longer be downloaded.`;
}

function describeRest({ canDownload, rejectedCount, rejections }: ImportResult) {
  if (rejectedCount <= rejections.length) {
    return undefined;
  }
  const shown = `The first ${rejections.length} are shown.`;
  return canDownload ? `${shown} The download has all ${formatNumber(rejectedCount)}.` : shown;
}

function describeAgreement({ datedCount, unreadDateCount, updatedCount }: ImportResult) {
  const leads = `${formatCount(datedCount, 'lead')} ${datedCount === 1 ? 'has' : 'have'}`;
  const people =
    updatedCount === 1
      ? '1 person was already in the list and got their date.'
      : `${formatNumber(updatedCount)} people were already in the list and got their date.`;
  const sentences = [
    ...(datedCount > 0 ? [`${leads} a date when they agreed.`] : []),
    ...(unreadDateCount > 0 ? [`${formatCount(unreadDateCount, 'date')} could not be read.`] : []),
    ...(updatedCount > 0 ? [people] : []),
  ];
  return sentences.length === 0 ? undefined : sentences.join(' ');
}

export function describeResult(result: ImportResult) {
  const { canDownload, rejectedCount } = result;
  const download =
    rejectedCount === 1 ? 'Download the row' : `Download the ${formatCount(rejectedCount, 'row')}`;
  return {
    title: describeTitle(result.importedCount),
    note: describeNote(result),
    agreement: describeAgreement(result),
    rest: describeRest(result),
    download: canDownload && rejectedCount > 0 ? download : undefined,
  };
}
