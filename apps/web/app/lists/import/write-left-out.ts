import type { LeftOutRows } from '@swift-wing/shared';

const byteOrderMark = '\uFEFF';
const needsQuotes = /[",\r\n]|^\s|\s$/;

function writeLine(values: readonly string[]) {
  const written = values.map((value) =>
    needsQuotes.test(value) ? `"${value.replaceAll('"', '""')}"` : value,
  );
  return `${written.join(',')}\r\n`;
}

export function writeLeftOut({ columns, rows }: Pick<LeftOutRows, 'columns' | 'rows'>) {
  return byteOrderMark + [columns, ...rows].map(writeLine).join('');
}

export function describeAttachment(fileName: string) {
  const plain = fileName.normalize('NFD').replaceAll(/[^\x20-\x7e]|["\\]/g, '');
  const encoded = encodeURIComponent(fileName).replaceAll(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
