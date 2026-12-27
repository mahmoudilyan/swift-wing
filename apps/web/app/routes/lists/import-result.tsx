import { importPageSchema } from '@swift-wing/shared';
import {
  Button,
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
  useTitleFocus(page);
  return (
    <Page>
      <PageBar
        title="Import finished"
        parent={
          <CrumbLink component={Link} to="/lists">
            Lists
          </CrumbLink>
        }
      />
      <PageBody isNarrow>
        <p>
          {result.fileName} is now the list {result.sheetName}.
        </p>
        <ul>
          <li>{formatCount(result.importedCount, 'row')} imported</li>
          <li>{formatCount(result.rejectedCount, 'row')} rejected</li>
        </ul>
        <Button variant="primary" component={Link} to={`/lists/${params.sheetId}`}>
          Open list
        </Button>
        {result.rejectedCount > 0 && (
          <DataTable
            isShownOnPhones
            label="Rejected rows, numbered by their line in the file"
            columns={[
              { key: 'line', width: 88 },
              { key: 'reason', width: 480 },
            ]}
          >
            <thead>
              <tr>
                <ColumnHeader>Line</ColumnHeader>
                <ColumnHeader>Reason</ColumnHeader>
              </tr>
            </thead>
            <tbody>
              {result.rejections.map(({ lineNumber, reason }) => (
                <TableRow key={lineNumber}>
                  <TableCell look="name">{lineNumber}</TableCell>
                  <TableCell>{reason}</TableCell>
                </TableRow>
              ))}
            </tbody>
          </DataTable>
        )}
        <PageLinks itemCount={result.rejectedCount} page={page} />
      </PageBody>
    </Page>
  );
}
