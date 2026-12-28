import type { Billing } from '@swift-wing/shared';
import { ColumnHeader, DataTable, SettingPart, TableCell, TableRow } from '@swift-wing/ui';
import { TextLink } from '../components/text-action.tsx';
import { BillingTextButton } from './billing-form.tsx';
import { describeInvoice } from './describe-invoice.ts';
import { describePaidWith } from './describe-payment-method.ts';
import classes from './invoices-part.module.css';

type InvoiceLines = { invoices: ReturnType<typeof describeInvoice>[] };

const columns = [
  { key: 'date', width: 200 },
  { key: 'use', width: 304 },
  { key: 'paid', width: 176 },
  { key: 'file', width: 200 },
];

function DownloadLink({
  address,
  date,
}: Pick<InvoiceLines['invoices'][number], 'address' | 'date'>) {
  return (
    <TextLink to={address} reloadDocument aria-label={`Download the invoice of ${date}`}>
      Download
    </TextLink>
  );
}

function InvoiceTable({ invoices }: InvoiceLines) {
  return (
    <DataTable label="Invoices" columns={columns}>
      <thead>
        <tr>
          <ColumnHeader>Date</ColumnHeader>
          <ColumnHeader>For</ColumnHeader>
          <ColumnHeader align="end">Paid</ColumnHeader>
          <ColumnHeader>Invoice</ColumnHeader>
        </tr>
      </thead>
      <tbody>
        {invoices.map(({ address, date, id, paid, use }) => (
          <TableRow key={id}>
            <TableCell>{date}</TableCell>
            <TableCell>{use}</TableCell>
            <TableCell align="end">{paid}</TableCell>
            <TableCell>
              <DownloadLink address={address} date={date} />
            </TableCell>
          </TableRow>
        ))}
      </tbody>
    </DataTable>
  );
}

function InvoiceRows({ invoices }: InvoiceLines) {
  return (
    <ul role="list" aria-label="Invoices" className={classes['rows']}>
      {invoices.map(({ address, date, id, paid, use }) => (
        <li key={id}>
          <span className={classes['words']}>
            <span className={classes['use']}>{use}</span>
            <span>
              {date}, {paid}
            </span>
          </span>
          <DownloadLink address={address} date={date} />
        </li>
      ))}
    </ul>
  );
}

function hasInvoicePart({ credits, invoices, isAdmin, setup }: Billing) {
  return isAdmin && setup !== 'not_set_up' && (credits.total !== null || invoices.length > 0);
}

function PaidWith({ paymentMethod, setup }: Billing) {
  return (
    paymentMethod !== null && (
      <div>
        {describePaidWith(paymentMethod)}{' '}
        {setup === 'ready' && <BillingTextButton intent="card">Change card</BillingTextButton>}
      </div>
    )
  );
}

export function InvoicesPart({ billing }: { billing: Billing }) {
  if (!hasInvoicePart(billing)) {
    return null;
  }
  const invoices = billing.invoices.map((invoice) => describeInvoice(invoice));
  return (
    <SettingPart title="Invoices" note={<PaidWith {...billing} />} width={880}>
      {invoices.length === 0 ? (
        <p className={classes['none']}>No invoices yet.</p>
      ) : (
        <>
          <InvoiceTable invoices={invoices} />
          <InvoiceRows invoices={invoices} />
        </>
      )}
      {billing.hasMoreInvoices && (
        <div>
          <TextLink to="/settings/plan?invoices=all" preventScrollReset>
            Show all
          </TextLink>
        </div>
      )}
    </SettingPart>
  );
}
