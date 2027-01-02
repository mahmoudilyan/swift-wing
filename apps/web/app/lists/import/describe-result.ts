import type { ImportResult } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../../format-count.ts';

function formatPeople(count: number) {
  return count === 1 ? '1 person' : `${formatNumber(count)} people`;
}

function describeTitle({ importedCount, updatedCount }: ImportResult) {
  if (importedCount > 0) {
    return `${formatCount(importedCount, 'lead')} imported`;
  }
  return updatedCount > 0 ? `${formatPeople(updatedCount)} got their date` : 'No leads imported';
}

function describeNote(result: ImportResult) {
  const { canDownload, fileName, importedCount, rejectedCount, updatedCount } = result;
  if (rejectedCount === 0) {
    return `Every row in ${fileName} was ${updatedCount > 0 ? 'used' : 'imported'}.`;
  }
  const rows = formatCount(importedCount + updatedCount + rejectedCount, 'row');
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

function describeAgreement(result: ImportResult) {
  const { datedCount, keptDateCount, refusedCount, unansweredCount } = result;
  const { unreadDateCount, updatedCount } = result;
  const withDate = `${formatCount(datedCount, 'lead')} ${datedCount === 1 ? 'has' : 'have'}`;
  const inList = `${formatPeople(updatedCount)} ${updatedCount === 1 ? 'was' : 'were'}`;
  const withOldDate = `${formatPeople(keptDateCount)} said no or withdrew, but still ${keptDateCount === 1 ? 'has' : 'have'}`;
  const withoutDate = (count: number) => `${formatCount(count, 'lead')} got no date, because`;
  const sentences: [number, string][] = [
    [datedCount, `${withDate} a date when they agreed.`],
    [unreadDateCount, `${formatCount(unreadDateCount, 'date')} could not be read.`],
    [unansweredCount, `${withoutDate(unansweredCount)} the file does not say how they agreed.`],
    [refusedCount, `${withoutDate(refusedCount)} they said no or withdrew.`],
    [
      keptDateCount,
      `${withOldDate} a date in this list. Delete it there, or put them on do not contact.`,
    ],
    [updatedCount, `${inList} already in the list and got their date.`],
  ];
  const words = sentences.flatMap(([count, sentence]) => (count > 0 ? [sentence] : []));
  return words.length === 0 ? undefined : words.join(' ');
}

export function describeResult(result: ImportResult) {
  const { canDownload, rejectedCount } = result;
  const download =
    rejectedCount === 1 ? 'Download the row' : `Download the ${formatCount(rejectedCount, 'row')}`;
  return {
    title: describeTitle(result),
    note: describeNote(result),
    agreement: describeAgreement(result),
    rest: describeRest(result),
    download: canDownload && rejectedCount > 0 ? download : undefined,
  };
}
