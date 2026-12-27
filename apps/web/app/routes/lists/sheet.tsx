import { pageSize, sheetPageSchema } from '@swift-wing/shared';
import {
  ColumnHeader,
  CrumbLink,
  DataTable,
  Page,
  PageBar,
  TableCell,
  TableRow,
} from '@swift-wing/ui';
import { Link } from 'react-router';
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
  const path = `/sheets/${encodeURIComponent(args.params.sheetId)}?page=${page}`;
  return { page, sheet: await loadFromApi(args, { path, schema: sheetPageSchema }) };
}

export default function Sheet({ loaderData: { page, sheet } }: Route.ComponentProps) {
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
    </Page>
  );
}
