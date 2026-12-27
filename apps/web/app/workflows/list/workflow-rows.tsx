import { formatCreditCount } from '@swift-wing/shared';
import type { WorkflowSummary } from '@swift-wing/shared';
import {
  ColumnHeader,
  DataTable,
  PhoneRow,
  PhoneRows,
  RowLink,
  StatusBadge,
  SwitchCell,
  TableCell,
  TableRow,
} from '@swift-wing/ui';
import { Link } from 'react-router';
import { formatNumber } from '../../format-count.ts';
import { describeLastRun, describePhoneState } from '../describe-last-run.ts';
import type { Clock } from '../format-when.ts';
import classes from './workflow-list.module.css';

type WorkflowRowsProps = {
  workflows: readonly WorkflowSummary[];
  clock: Clock;
  onSwitch: (workflow: WorkflowSummary, enabled: boolean) => void;
};

function writeAddress({ id, state: { failedStepId } }: WorkflowSummary) {
  return failedStepId === null ? `/workflows/${id}` : `/workflows/${id}?step=${failedStepId}`;
}

const columns = [
  { key: 'name', width: 344, isGrowing: true },
  { key: 'start', width: 304 },
  { key: 'use', width: 96 },
  { key: 'run', width: 240 },
  { key: 'leads', width: 136 },
  { key: 'credits', width: 112 },
];

function WorkflowTable({ clock, onSwitch, workflows }: WorkflowRowsProps) {
  return (
    <DataTable label="Workflows" columns={columns}>
      <thead>
        <tr>
          <ColumnHeader>Workflow</ColumnHeader>
          <ColumnHeader>Starts when</ColumnHeader>
          <ColumnHeader>In use</ColumnHeader>
          <ColumnHeader>Last run</ColumnHeader>
          <ColumnHeader align="end">Leads this month</ColumnHeader>
          <ColumnHeader align="end">Credits</ColumnHeader>
        </tr>
      </thead>
      <tbody>
        {workflows.map((workflow) => {
          const { creditMicros, enabled, id, leadCount, name, startsWhen, state } = workflow;
          const { status, words } = describeLastRun(state, clock);
          return (
            <TableRow key={id}>
              <TableCell look="name" title={name} data-off={enabled ? undefined : true}>
                <RowLink component={Link} to={writeAddress(workflow)} className={classes['name']}>
                  {name}
                </RowLink>
              </TableCell>
              <TableCell>{startsWhen}</TableCell>
              <SwitchCell
                label={`${name} in use`}
                checked={enabled}
                onChange={(isOn) => {
                  onSwitch(workflow, isOn);
                }}
              />
              <TableCell title={words}>
                <StatusBadge status={status}>{words}</StatusBadge>
              </TableCell>
              <TableCell align="end">{formatNumber(leadCount)}</TableCell>
              <TableCell align="end">{formatCreditCount(creditMicros)}</TableCell>
            </TableRow>
          );
        })}
      </tbody>
    </DataTable>
  );
}

export function WorkflowRows(props: WorkflowRowsProps) {
  const { clock, workflows } = props;
  return (
    <>
      <WorkflowTable {...props} />
      <PhoneRows label="Workflows">
        {workflows.map((workflow) => {
          const { status, words } = describePhoneState(workflow, clock);
          return (
            <PhoneRow
              key={workflow.id}
              component={Link}
              to={writeAddress(workflow)}
              title={workflow.name}
              note={workflow.startsWhen}
              isMuted={!workflow.enabled}
              state={<StatusBadge status={status}>{words}</StatusBadge>}
            />
          );
        })}
      </PhoneRows>
    </>
  );
}
