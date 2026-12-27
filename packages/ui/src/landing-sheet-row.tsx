import type { ReactNode } from 'react';
import classes from './landing-sheet-row.module.css';
import type { Optional } from './optional.ts';

export type LandingSheetProps = { label: string; children: ReactNode };

export function LandingSheet({ label, children }: LandingSheetProps) {
  return (
    <table aria-label={label} className={classes['sheet']}>
      <thead>
        <tr className={classes['header']}>
          <td />
          <th scope="col">Company</th>
          <th scope="col">Domain</th>
          <th scope="col">Work email</th>
          <th scope="col">Answered by</th>
          <th scope="col">Cost so far</th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

export type LandingSheetRowProps = { number: number; company: string; domain: string } & Optional<{
  email: string;
  source: string;
  cost: string;
  state: 'answered' | 'active' | 'waiting';
}>;

export function LandingSheetRow({
  number,
  company,
  domain,
  email,
  source,
  cost,
  state = 'answered',
}: LandingSheetRowProps) {
  return (
    <tr className={classes['row']} data-state={state}>
      <td className={classes['number']}>{number}</td>
      <th scope="row" className={classes['company']}>
        {company}
      </th>
      <td className={classes['domain']}>{domain}</td>
      <td className={classes['email']}>{email}</td>
      <td>{source}</td>
      <td>{cost}</td>
    </tr>
  );
}
