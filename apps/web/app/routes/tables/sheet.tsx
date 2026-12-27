import { Container, Stack, Table, Text } from '@mantine/core';
import { pageSize, sheetPageSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import { FocusedTitle } from '../../components/focused-title.tsx';
import { PageLinks } from '../../components/page-links.tsx';
import { ScrollRegion } from '../../components/scroll-region.tsx';
import { formatCount } from '../../format-count.ts';
import { readPage } from '../../read-page.ts';
import type { Route } from './+types/sheet';

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData.sheet.name} | Swiftwing` }];
}

export async function loader(args: Route.LoaderArgs) {
  const page = readPage(args.request);
  const path = `/sheets/${encodeURIComponent(args.params.sheetId)}?page=${page}`;
  return { page, sheet: await loadFromApi(args, { path, schema: sheetPageSchema }) };
}

export default function Sheet({ loaderData: { page, sheet } }: Route.ComponentProps) {
  return (
    <Container component="main" size="xl" py="xl">
      <Stack>
        <FocusedTitle key={page} isPageTitle>
          {sheet.name}
        </FocusedTitle>
        <Text>
          {formatCount(sheet.rowCount, 'row')}, {formatCount(sheet.columns.length, 'column')}
        </Text>
        {sheet.columns.length === 0 ? (
          <Text>This table is empty.</Text>
        ) : (
          <ScrollRegion label={sheet.name}>
            <Table withTableBorder withColumnBorders>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">Row</Table.Th>
                  {sheet.columns.map(({ id, name }) => (
                    <Table.Th key={id} scope="col" miw={160}>
                      {name}
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {sheet.rows.map(({ id, values }, index) => (
                  <Table.Tr key={id}>
                    <Table.Th scope="row">{(page - 1) * pageSize + index + 1}</Table.Th>
                    {sheet.columns.map(({ id: columnId, key }) => (
                      <Table.Td key={columnId}>
                        <Text size="sm" lineClamp={2} maw={320}>
                          {values[key]}
                        </Text>
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollRegion>
        )}
        <PageLinks itemCount={sheet.rowCount} page={page} />
      </Stack>
    </Container>
  );
}
