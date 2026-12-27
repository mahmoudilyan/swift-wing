import type { Billing, BillingPlan } from '@swift-wing/shared';
import { Button, ColumnHeader, DataTable, SettingPart, TableCell, TableRow } from '@swift-wing/ui';
import { Link, useRevalidator } from 'react-router';
import { formatNumber } from '../format-count.ts';
import { BillingButton, BillingTextButton } from './billing-form.tsx';
import { describeCreditCount } from './describe-credits-part.ts';
import { canCancelPlan, describePlanNotes, pickPlanAction, priceIn } from './describe-plans.ts';
import type { PlanAction } from './describe-plans.ts';
import classes from './plan-part.module.css';

type PlanPartProps = { billing: Billing };

const columns = [
  { key: 'plan', width: 200 },
  { key: 'credits', width: 152 },
  { key: 'price', width: 152 },
  { key: 'more', width: 176 },
  { key: 'action', width: 200 },
];

type ActionProps = { action: PlanAction | null; plan: BillingPlan; isWide?: boolean };

function PlanActionPart({ action, isWide = false, plan }: ActionProps) {
  switch (action?.kind) {
    case 'text':
      return <span className={classes[action.isSoft ? 'soft' : 'strong']}>{action.text}</span>;
    case 'keep':
      return (
        <BillingButton intent="keep" isWide={isWide}>
          {action.label}
        </BillingButton>
      );
    case 'change':
      return (
        <Button
          component={Link}
          to={`/settings/plan/change/${plan.key}`}
          preventScrollReset
          size="action"
          disabled={action.isDisabled}
          isWide={isWide}
        >
          {action.label}
        </Button>
      );
    case undefined:
      return null;
  }
}

function PlanTable({ billing }: PlanPartProps) {
  const price = priceIn(billing);
  return (
    <DataTable label="Plans" columns={columns} rowSize="tall">
      <thead>
        <tr>
          <ColumnHeader>Plan</ColumnHeader>
          <ColumnHeader align="end">Credits a month</ColumnHeader>
          <ColumnHeader align="end">Price a month</ColumnHeader>
          <ColumnHeader align="end">1,000 more credits</ColumnHeader>
          <ColumnHeader isNameHidden>Action</ColumnHeader>
        </tr>
      </thead>
      <tbody>
        {billing.plans.map((plan) => (
          <TableRow key={plan.key} isSelected={plan.state === 'current'}>
            <TableCell look="name">{plan.name}</TableCell>
            <TableCell align="end">{formatNumber(plan.monthlyCredits)}</TableCell>
            <TableCell align="end">{price(plan.monthlyPrice)}</TableCell>
            <TableCell align="end">{price(plan.creditPrice)}</TableCell>
            <TableCell>
              <PlanActionPart plan={plan} action={pickPlanAction(plan, billing)} />
            </TableCell>
          </TableRow>
        ))}
      </tbody>
    </DataTable>
  );
}

function PlanBlocks({ billing }: PlanPartProps) {
  const price = priceIn(billing);
  return (
    <ul role="list" aria-label="Plans" className={classes['plans']}>
      {billing.plans.map((plan) => {
        const action = pickPlanAction(plan, billing);
        return (
          <li
            key={plan.key}
            className={classes['plan']}
            data-current={plan.state === 'current' ? true : undefined}
          >
            <h3>{plan.name}</h3>
            <p>{describeCreditCount(plan.monthlyCredits)} a month</p>
            <p>{price(plan.monthlyPrice)} a month</p>
            <p>{price(plan.creditPrice)} for 1,000 more</p>
            {action !== null && (
              <div className={classes['action']}>
                <PlanActionPart plan={plan} action={action} isWide />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Unreachable() {
  const { revalidate, state } = useRevalidator();
  return (
    <div className={classes['unreachable']}>
      <p>We could not reach our payment provider. Try again in a moment.</p>
      <Button isBusy={state === 'loading'} onClick={() => void revalidate()}>
        {state === 'loading' ? 'Trying again' : 'Try again'}
      </Button>
    </div>
  );
}

function PlanNotes({ billing }: PlanPartProps) {
  return (
    <div className={classes['notes']}>
      {describePlanNotes(billing).map((note) => (
        <p key={note}>{note}</p>
      ))}
      {canCancelPlan(billing) && <BillingTextButton intent="cancel">Cancel plan</BillingTextButton>}
    </div>
  );
}

export function PlanPart({ billing }: PlanPartProps) {
  const { credits, plans, setup } = billing;
  if (setup === 'not_set_up' || credits.total === null) {
    return null;
  }
  return setup === 'unreachable' ? (
    <SettingPart title="Plan" width={880}>
      <Unreachable />
    </SettingPart>
  ) : (
    <SettingPart title="Plan" note={<PlanNotes billing={billing} />} width={880}>
      {plans.length > 0 && (
        <>
          <PlanTable billing={billing} />
          <PlanBlocks billing={billing} />
        </>
      )}
    </SettingPart>
  );
}
