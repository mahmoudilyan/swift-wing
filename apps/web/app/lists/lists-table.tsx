import type { ListPage, ListQuery } from '@swift-wing/shared';
import { formatCreditCount } from '@swift-wing/shared';
import { ColumnHeader, DataTable, RowLink, TableCell, TableRow } from '@swift-wing/ui';
import { Link } from 'react-router';
import { formatNumber } from '../format-count.ts';
import { ChangedTime } from './changed-time.tsx';
import { describeSource } from './describe-list.ts';
import type { ListEntry } from './describe-list.ts';
import { ListActivity } from './list-activity.tsx';
import { readSort, sortBy } from './list-view.ts';
import type { ListSortKey } from './list-view.ts';
import type { ListViewState } from './use-list-view.ts';

type Column = { key: ListSortKey; name: string; width: number; align?: 'end' };

const columns: readonly Column[] = [
  { key: 'name', name: 'List', width: 336 },
  { key: 'source', name: 'Made from', width: 200 },
  { key: 'leads', name: 'Leads', width: 96, align: 'end' },
  { key: 'emails', name: 'Emails found', width: 152, align: 'end' },
  { key: 'run', name: 'Last run', width: 208 },
  { key: 'changed', name: 'Changed', width: 128 },
  { key: 'credits', name: 'Credits', width: 112, align: 'end' },
];

function ListRow({ list, loadedAt }: { list: ListEntry; loadedAt: string }) {
  const { id, name, leadCount, emailCount, activity, changedAt, spentMicros } = list;
  return (
    <TableRow>
      <TableCell look="name" title={name}>
        <RowLink component={Link} to={`/lists/${id}`}>
          {name}
        </RowLink>
      </TableCell>
      <TableCell>{describeSource(list)}</TableCell>
      <TableCell align="end">{formatNumber(leadCount)}</TableCell>
      <TableCell align="end">{emailCount === null ? '' : formatNumber(emailCount)}</TableCell>
      <TableCell>
        <ListActivity activity={activity} source={list.source} />
      </TableCell>
      <TableCell look="note">
        <ChangedTime changedAt={changedAt} loadedAt={loadedAt} />
      </TableCell>
      <TableCell align="end">{formatCreditCount(spentMicros)}</TableCell>
    </TableRow>
  );
}

type ListsTableProps = Pick<ListPage, 'lists'> &
  Pick<ListViewState, 'change'> & { loadedAt: string; view: ListQuery };

export function ListsTable({ change, lists, loadedAt, view }: ListsTableProps) {
  return (
    <DataTable label="Lists" columns={columns}>
      <thead>
        <tr>
          {columns.map(({ key, name, align }) => (
            <ColumnHeader
              key={key}
              align={align}
              sort={readSort(view, key)}
              onSort={() => void change(sortBy(view, key))}
            >
              {name}
            </ColumnHeader>
          ))}
        </tr>
      </thead>
      <tbody>
        {lists.map((list) => (
          <ListRow key={list.id} list={list} loadedAt={loadedAt} />
        ))}
      </tbody>
    </DataTable>
  );
}
