import { Anchor, Button, Container, Group, Stack, Table, Text, Title } from '@mantine/core';
import { sheetListSchema } from '@swift-wing/shared';
import { Link } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { formatCount } from '../../format-count.ts';
import type { Route } from './+types/list';

export function meta() {
  return [{ title: 'Tables | Swiftwing' }];
}

export function loader(args: Route.LoaderArgs) {
  return loadFromApi(args, { path: '/sheets', schema: sheetListSchema });
}

export default function TableList({ loaderData: sheets }: Route.ComponentProps) {
  return (
    <Container component="main" size="sm" py="xl">
      <Stack>
        <Group justify="space-between">
          <Title order={1}>Tables</Title>
          <Button component={Link} to="/tables/new">
            New table
          </Button>
        </Group>
        {sheets.length === 0 ? (
          <Text>You have no tables yet.</Text>
        ) : (
          <Table layout="fixed">
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">Name</Table.Th>
                <Table.Th scope="col" w={140}>
                  Size
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {sheets.map(({ id, name, rowCount }) => (
                <Table.Tr key={id}>
                  <Table.Td>
                    <Anchor
                      component={Link}
                      to={`/tables/${id}`}
                      underline="always"
                      style={{ overflowWrap: 'anywhere' }}
                    >
                      {name}
                    </Anchor>
                  </Table.Td>
                  <Table.Td>{formatCount(rowCount, 'row')}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Container>
  );
}
