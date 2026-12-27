const formulaStart = /^[=@\t\r]/;
const signedNumber = /^[+-][\d\s().-]*\d$/;
const needsQuotes = /[",\r\n]|^\s|\s$/;
const byteOrderMark = '\uFEFF';

function disarm(value: string) {
  const isSigned = value.startsWith('+') || value.startsWith('-');
  return formulaStart.test(value) || (isSigned && !signedNumber.test(value)) ? `'${value}` : value;
}

function writeValue(value: string) {
  const safe = disarm(value);
  return needsQuotes.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function writeLine(values: readonly string[]) {
  return `${values.map(writeValue).join(',')}\r\n`;
}

export async function* writeCsv(
  columns: readonly { key: number; name: string }[],
  batches: AsyncIterable<readonly { values: Record<string, string> }[]>,
): AsyncGenerator<string> {
  yield byteOrderMark + writeLine(columns.map(({ name }) => name));
  for await (const rows of batches) {
    yield rows
      .map(({ values }) => writeLine(columns.map(({ key }) => values[String(key)] ?? '')))
      .join('');
  }
}

export function describeAttachment(listName: string, { isSample }: { isSample: boolean }) {
  const words = listName
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');
  const name = `${words.length === 0 ? 'leads' : words.join('-')}${isSample ? '-sample-data' : ''}.csv`;
  const plain = name.normalize('NFD').replaceAll(/[^\x20-\x7e]/g, '');
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
