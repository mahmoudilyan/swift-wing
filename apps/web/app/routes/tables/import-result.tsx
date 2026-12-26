import { Button, Container, List, Stack, Table, Text } from '@mantine/core';
import { importPageSchema } from '@swift-wing/shared';
import { Link } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { FocusedTitle } from '../../components/focused-title.tsx';
import { PageLinks } from '../../components/page-links.tsx';
import { formatCount } from '../../format-count.ts';
import { readPage } from '../../read-page.ts';
import type { Route } from './+types/import-result';

export function meta() {
  return [{ title: 'Import finished | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const page = readPage(args.request);
  const path = `/sheets/${encodeURIComponent(args.params.sheetId)}/import?page=${page}`;
  return { page, result: await loadFromApi(args, { path, schema: importPageSchema }) };
}

export default function ImportResult({
  loaderData: { page, result },
  params,
}: Route.ComponentProps) {
  return (
    <Container component="main" size="sm" py="xl">
      <Stack align="flex-start">
        <FocusedTitle key={page} isPageTitle>
          Import finished
        </FocusedTitle>
        <Text style={{ overflowWrap: 'anywhere' }}>
          {result.fileName} is now the table {result.sheetName}.
        </Text>
        <List>
          <List.Item>{formatCount(result.importedCount, 'row')} imported</List.Item>
          <List.Item>{formatCount(result.rejectedCount, 'row')} rejected</List.Item>
        </List>
        <Button component={Link} to={`/tables/${params.sheetId}`}>
          Open table
        </Button>
        {result.rejectedCount > 0 && (
          <Table captionSide="top">
            <Table.Caption ta="start">
              Rejected rows, numbered by their line in the file
            </Table.Caption>
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">Row</Table.Th>
                <Table.Th scope="col">Reason</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {result.rejections.map(({ lineNumber, reason }) => (
                <Table.Tr key={lineNumber}>
                  <Table.Th scope="row">{lineNumber}</Table.Th>
                  <Table.Td>{reason}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
        <PageLinks itemCount={result.rejectedCount} page={page} />
      </Stack>
    </Container>
  );
}
