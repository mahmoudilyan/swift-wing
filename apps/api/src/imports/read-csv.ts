import { Readable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { CsvError, parse } from 'csv-parse';
import { z } from 'zod';
import { findSeparator } from './find-separator.ts';

const chunkSize = 64 * 1024;
const maximumColumnCount = 500;
const maximumRowCount = 50_000;
const maximumValueCount = 10_000;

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

async function* splitIntoChunks(text: string) {
  const bytes = Buffer.from(text);
  for (let start = 0; start < bytes.length; start += chunkSize) {
    yield bytes.subarray(start, start + chunkSize);
    await setImmediate();
  }
}

function describePlace(lastReadLine: number) {
  return lastReadLine === 0 ? 'on the first line with text' : `after line ${lastReadLine}`;
}

async function* readLines(text: string): AsyncGenerator<CsvLine> {
  let lastReadLine = 0;
  const separator = findSeparator(text);
  const parser = parse({
    cast: (value, { index }) => {
      if (index >= maximumValueCount) {
        throw new UnreadableFileError(
          `The row ${describePlace(lastReadLine)} has more than 10,000 values. Remove the extra separators first.`,
        );
      }
      return value;
    },
    delimiter: separator,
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
    for await (const item of Readable.from(splitIntoChunks(text)).pipe(parser)) {
      const { info, raw, record } = recordSchema.parse(item);
      const source = raw.replace(/^\n+/, '').replace(/\n$/, '');
      if (source.includes(separator) || source.trim() !== '') {
        yield { lineNumber: info.lines - source.split('\n').length + 1, values: record };
      }
    }
  } catch (error) {
    if (error instanceof CsvError && error.code === 'CSV_QUOTE_NOT_CLOSED') {
      throw new UnreadableFileError(
        `A quotation mark opened ${describePlace(lastReadLine)} is never closed.`,
      );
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
  if (columns.length > maximumColumnCount) {
    throw new UnreadableFileError('The file has more than 500 columns. Remove some of them first.');
  }
  const rows: CsvRow[] = [];
  for await (const line of lines) {
    if (rows.length === maximumRowCount) {
      throw new UnreadableFileError(
        'The file has more than 50,000 rows. Split it into smaller files.',
      );
    }
    rows.push({
      lineNumber: line.lineNumber,
      values: line.values.slice(0, columns.length),
      reason: describeMismatch(line.values.length, columns.length),
    });
  }
  if (rows.length === 0) {
    throw new UnreadableFileError('The file has a header but no rows below it.');
  }
  return { columns, rows };
}
