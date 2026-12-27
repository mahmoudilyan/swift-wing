import { listHeadSchema, pageSize, sheetPageSchema } from '@swift-wing/shared';
import {
  Button,
  ColumnHeader,
  CrumbLink,
  DataTable,
  IconButton,
  Menu,
  Page,
  PageBar,
  TableCell,
  TableRow,
} from '@swift-wing/ui';
import { Link, Outlet } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { PageBody } from '../../components/page-body.tsx';
import { PageLinks } from '../../components/page-links.tsx';
import { formatCount } from '../../format-count.ts';
import { readPage } from '../../read-page.ts';
import { useTitleFocus } from '../../use-title-focus.ts';
import type { Route } from './+types/sheet';

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData.sheet.name} | Swiftwing` }];
}

export async function loader(args: Route.LoaderArgs) {
  const page = readPage(args.request);
  const listId = encodeURIComponent(args.params.listId);
  const [{ isLive }, sheet] = await Promise.all([
    loadFromApi(args, { path: `/lists/${listId}`, schema: listHeadSchema }),
    loadFromApi(args, { path: `/sheets/${listId}?page=${page}`, schema: sheetPageSchema }),
  ]);
  return { isLive, page, sheet };
}

function ListActions() {
  return (
    <Menu>
      <Menu.Target>
        <IconButton icon="chevron-down" label="List actions" />
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item component={Link} to="rename" preventScrollReset>
          Rename list
        </Menu.Item>
        <Menu.Item component={Link} to="delete" preventScrollReset data-danger="">
          Delete list
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

function AddLeads({ listId }: { listId: string }) {
  return (
    <>
      <Button icon="import" component={Link} to="import" preventScrollReset>
        Import leads
      </Button>
      <Button icon="search" component={Link} to={`/lists/new?into=${listId}`}>
        Find people
      </Button>
    </>
  );
}

export default function Sheet({ loaderData: { isLive, page, sheet } }: Route.ComponentProps) {
  useTitleFocus(page);
  return (
    <Page>
      <PageBar
        title={sheet.name}
        count={formatCount(sheet.rowCount, 'lead')}
        parent={
          <CrumbLink component={Link} to="/lists">
            Lists
          </CrumbLink>
        }
        titleEnd={<ListActions />}
        actions={!isLive && <AddLeads listId={sheet.id} />}
      />
      {sheet.columns.length === 0 ? (
        <PageBody>
          <p>This list is empty.</p>
        </PageBody>
      ) : (
        <DataTable
          isShownOnPhones
          label={sheet.name}
          columns={sheet.columns.map(({ id }) => ({ key: id, width: 208 }))}
        >
          <thead>
            <tr>
              {sheet.columns.map(({ id, name }) => (
                <ColumnHeader key={id}>{name}</ColumnHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map(({ id, values }) => (
              <TableRow key={id}>
                {sheet.columns.map(({ id: columnId, key }, index) => (
                  <TableCell key={columnId} look={index === 0 ? 'name' : 'plain'}>
                    {values[key]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </tbody>
        </DataTable>
      )}
      {sheet.rowCount > pageSize && (
        <PageBody>
          <PageLinks itemCount={sheet.rowCount} page={page} />
        </PageBody>
      )}
      <Outlet />
    </Page>
  );
}
