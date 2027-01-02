import type { ImportResult } from '@swift-wing/shared';
import { Button, ColumnHeader, DataTable, Dialog, TableCell, TableRow } from '@swift-wing/ui';
import { Link } from 'react-router';
import { useMedia } from '../../use-media.ts';
import { describeResult } from './describe-result.ts';
import classes from './result-step.module.css';
import { StackedRow, StackedRows } from './stacked-rows.tsx';

const tableLabel = 'Rows that were left out';

type LeftOutProps = Pick<ImportResult, 'rejections'>;

function LeftOutTable({ rejections }: LeftOutProps) {
  return (
    <DataTable
      label={tableLabel}
      columns={[
        { key: 'line', width: 184 },
        { key: 'row', width: 268 },
        { key: 'reason', width: 260 },
      ]}
    >
      <thead>
        <tr>
          <ColumnHeader>Line</ColumnHeader>
          <ColumnHeader>Row</ColumnHeader>
          <ColumnHeader>Why it was left out</ColumnHeader>
        </tr>
      </thead>
      <tbody>
        {rejections.map(({ lineNumber, reason, summary }) => (
          <TableRow key={lineNumber}>
            <TableCell look="name">{lineNumber}</TableCell>
            <TableCell look="note">{summary}</TableCell>
            <TableCell>{reason}</TableCell>
          </TableRow>
        ))}
      </tbody>
    </DataTable>
  );
}

function LeftOutList({ rejections }: LeftOutProps) {
  return (
    <StackedRows label={tableLabel}>
      {rejections.map(({ lineNumber, reason, summary }) => (
        <StackedRow key={lineNumber} title={`Line ${lineNumber}`} note={summary}>
          <span>{reason}</span>
        </StackedRow>
      ))}
    </StackedRows>
  );
}

type ResultStepProps = { importId: string; result: ImportResult; onClose: () => void };

export function ResultStep({ importId, result, onClose }: ResultStepProps) {
  const isPhone = useMedia('(max-width: 47.99em)');
  const { agreement, download, note, rest, title } = describeResult(result);
  const LeftOut = isPhone ? LeftOutList : LeftOutTable;
  return (
    <Dialog
      isOpen
      startsAt="title"
      width={760}
      title={title}
      note={note}
      onClose={onClose}
      footerNote="Importing costs no credits"
      actions={
        <>
          {download !== undefined && (
            <Button component="a" download href={`/lists/imports/${importId}/left-out.csv`}>
              {download}
            </Button>
          )}
          <Button variant="primary" component={Link} to={`/lists/${result.listId}`}>
            Open list
          </Button>
        </>
      }
    >
      {agreement !== undefined && <p className={classes['agreement']}>{agreement}</p>}
      {result.rejections.length > 0 && <LeftOut rejections={result.rejections} />}
      {rest !== undefined && <p className={classes['rest']}>{rest}</p>}
    </Dialog>
  );
}
