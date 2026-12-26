import { Checkbox, Stack, Table, Text, TextInput } from '@mantine/core';
import type { ImportPreview } from '@swift-wing/shared';
import { ScrollRegion } from './scroll-region.tsx';

export type EditedColumn = {
  index: number;
  name: string;
  isIncluded: boolean;
};

type PreviewTableProps = {
  columns: EditedColumn[];
  onColumnChange: (column: EditedColumn) => void;
  problems: ReadonlyMap<number, string>;
  rows: ImportPreview['rows'];
};

export function PreviewTable({ columns, onColumnChange, problems, rows }: PreviewTableProps) {
  const hasRejections = rows.some(({ reason }) => reason !== null);

  return (
    <ScrollRegion label="First rows of the file">
      <Table withTableBorder withColumnBorders verticalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">Row</Table.Th>
            {hasRejections && (
              <Table.Th scope="col" miw={200}>
                Check
              </Table.Th>
            )}
            {columns.map((column) => (
              <Table.Th key={column.index} scope="col" miw={200} style={{ verticalAlign: 'top' }}>
                <Stack gap="xs">
                  <Checkbox
                    label="Import"
                    aria-label={`Import column ${column.index + 1}`}
                    checked={column.isIncluded}
                    onChange={(event) => {
                      onColumnChange({ ...column, isIncluded: event.currentTarget.checked });
                    }}
                  />
                  <TextInput
                    aria-label={`Name of column ${column.index + 1}`}
                    disabled={!column.isIncluded}
                    error={problems.get(column.index)}
                    value={column.name}
                    onChange={(event) => {
                      onColumnChange({ ...column, name: event.currentTarget.value });
                    }}
                  />
                </Stack>
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map(({ lineNumber, reason, values }) => (
            <Table.Tr key={lineNumber}>
              <Table.Th scope="row">{lineNumber}</Table.Th>
              {hasRejections && (
                <Table.Td>{reason === null ? 'Ready' : `Will be rejected. ${reason}`}</Table.Td>
              )}
              {columns.map(({ index, isIncluded }) => (
                <Table.Td key={index}>
                  <Text
                    size="sm"
                    lineClamp={2}
                    maw={320}
                    {...(isIncluded ? {} : { c: 'dimmed', td: 'line-through' })}
                  >
                    {values[index]}
                  </Text>
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </ScrollRegion>
  );
}
