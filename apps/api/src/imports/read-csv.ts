import { CsvError, parse } from 'csv-parse';
import { z } from 'zod';

const maximumRowCount = 50_000;
const separators = [',', ';', '\t'];

const recordSchema = z.object({
  info: z.object({ lines: z.number() }),
  raw: z.string(),
  record: z.array(z.string()),
});

type CsvLine = {
  lineNumber: number;
  values: string[];
};

export type CsvRow = CsvLine & { reason: string | null };

export type CsvFile = {
  columns: string[];
  rows: CsvRow[];
};

export class UnreadableFileError extends Error {}

function decode(content: Uint8Array) {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    throw new UnreadableFileError(
      'The file is not saved as UTF-8 text. In Excel, choose "CSV UTF-8" when saving.',
    );
  }
  if (text.includes('\0')) {
    throw new UnreadableFileError('The file is not a text file.');
  }
  return text.replace(/\r\n?/g, '\n');
}

function findSeparator(text: string) {
  const [header = ''] = text
    .trimStart()
    .replace(/"[^"]*"/g, '')
    .split('\n', 1);
  const counts = separators.map((separator) => header.split(separator).length);
  return separators[counts.indexOf(Math.max(...counts))] ?? ',';
}

function describeOpenQuote(lastReadLine: number) {
  const place = lastReadLine === 0 ? 'on the first line with text' : `after line ${lastReadLine}`;
  return `A quotation mark opened ${place} is never closed.`;
}

async function* readLines(text: string): AsyncGenerator<CsvLine> {
  let lastReadLine = 0;
  const parser = parse(text, {
    delimiter: findSeparator(text),
    info: true,
    on_record: (record, { lines }) => {
      lastReadLine = lines;
      return record;
    },
    raw: true,
    record_delimiter: '\n',
    relax_column_count: true,
    relax_quotes: true,
    skip_empty_lines: true,
  });
  try {
    for await (const item of parser) {
      const { info, raw, record } = recordSchema.parse(item);
      const source = raw.replace(/^\n+/, '').replace(/\n$/, '');
      if (source.trim() !== '') {
        yield { lineNumber: info.lines - source.split('\n').length + 1, values: record };
      }
    }
  } catch (error) {
    if (error instanceof CsvError && error.code === 'CSV_QUOTE_NOT_CLOSED') {
      throw new UnreadableFileError(describeOpenQuote(lastReadLine));
    }
    throw error;
  }
}

function describeMismatch(valueCount: number, columnCount: number) {
  return valueCount === columnCount
    ? null
    : `It has ${valueCount} ${valueCount === 1 ? 'value' : 'values'}, but the header has ${columnCount}.`;
}

export async function readCsv(content: Uint8Array): Promise<CsvFile> {
  const lines = readLines(decode(content));
  const header = await lines.next();
  if (header.done) {
    throw new UnreadableFileError('The file is empty.');
  }
  const columns = header.value.values;
  const rows: CsvRow[] = [];
  for await (const line of lines) {
    if (rows.length === maximumRowCount) {
      throw new UnreadableFileError(
        'The file has more than 50,000 rows. Split it into smaller files.',
      );
    }
    rows.push({ ...line, reason: describeMismatch(line.values.length, columns.length) });
  }
  if (rows.length === 0) {
    throw new UnreadableFileError('The file has a header but no rows below it.');
  }
  return { columns, rows };
}
