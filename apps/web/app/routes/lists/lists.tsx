import { sheetListSchema } from '@swift-wing/shared';
import {
  Button,
  ColumnHeader,
  DataTable,
  EmptyState,
  IconButton,
  Page,
  PageBar,
  PhoneRow,
  PhoneRows,
  RowLink,
  TableCell,
  TableRow,
} from '@swift-wing/ui';
import { Link } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { PageBody } from '../../components/page-body.tsx';
import { formatCount, formatNumber } from '../../format-count.ts';
import type { Route } from './+types/lists';

export function meta() {
  return [{ title: 'Lists | Swiftwing' }];
}

export function loader(args: Route.LoaderArgs) {
  return loadFromApi(args, { path: '/sheets', schema: sheetListSchema });
}

function NewListButton() {
  return (
    <Button variant="primary" icon="plus" component={Link} to="/lists/new">
      New list
    </Button>
  );
}

export default function Lists({ loaderData: lists }: Route.ComponentProps) {
  if (lists.length === 0) {
    return (
      <Page>
        <PageBar title="Lists" />
        <PageBody>
          <EmptyState title="Start with a list of leads" actions={<NewListButton />}>
            You have no lists yet. Import a CSV, or start with an empty list.
          </EmptyState>
        </PageBody>
      </Page>
    );
  }
  return (
    <Page>
      <PageBar
        title="Lists"
        count={formatCount(lists.length, 'list')}
        actions={<NewListButton />}
        phoneAction={
          <IconButton size="phone" icon="plus" label="New list" component={Link} to="/lists/new" />
        }
      />
      <DataTable
        label="Lists"
        columns={[
          { key: 'name', width: 336 },
          { key: 'leads', width: 96 },
        ]}
      >
        <thead>
          <tr>
            <ColumnHeader>List</ColumnHeader>
            <ColumnHeader align="end">Leads</ColumnHeader>
          </tr>
        </thead>
        <tbody>
          {lists.map(({ id, name, rowCount }) => (
            <TableRow key={id}>
              <TableCell look="name" title={name}>
                <RowLink component={Link} to={`/lists/${id}`}>
                  {name}
                </RowLink>
              </TableCell>
              <TableCell align="end">{formatNumber(rowCount)}</TableCell>
            </TableRow>
          ))}
        </tbody>
      </DataTable>
      <PhoneRows label="Lists">
        {lists.map(({ id, name, rowCount }) => (
          <PhoneRow
            key={id}
            component={Link}
            to={`/lists/${id}`}
            title={name}
            note={formatCount(rowCount, 'lead')}
          />
        ))}
      </PhoneRows>
    </Page>
  );
}
