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

export function describeResult(result: ImportResult) {
  const { canDownload, rejectedCount } = result;
  const download =
    rejectedCount === 1 ? 'Download the row' : `Download the ${formatCount(rejectedCount, 'row')}`;
  return {
    title: describeTitle(result.importedCount),
    note: describeNote(result),
    rest: describeRest(result),
    download: canDownload && rejectedCount > 0 ? download : undefined,
  };
}
