import type { Billing } from '@swift-wing/shared';
import { Notice } from '@swift-wing/ui';
import { BillingButton } from './billing-form.tsx';
import { describeDone, describePaymentProblem } from './describe-billing-notice.ts';
import type { BillingNotice, Done } from './describe-billing-notice.ts';

function Message({ isFailure = false, text, title }: BillingNotice) {
  return (
    <Notice title={title} tone={isFailure ? 'failed' : 'plain'}>
      {text}
    </Notice>
  );
}

type BillingMessageProps = { billing: Billing; done: Done | null };

export function BillingMessage({ billing, done }: BillingMessageProps) {
  if (done !== null) {
    return <Message {...describeDone(done, billing)} />;
  }
  const problem = describePaymentProblem(billing);
  return problem !== null && problem.action === undefined ? <Message {...problem} /> : null;
}

type BillingProblemProps = { billing: Billing; error: string | undefined };

export function BillingProblem({ billing, error }: BillingProblemProps) {
  const problem = describePaymentProblem(billing);
  return (
    <>
      {error !== undefined && <Notice isAnnounced title={error} />}
      {problem?.action !== undefined && (
        <Notice
          title={problem.title}
          tone={problem.isFailure === true ? 'failed' : 'plain'}
          action={
            billing.isAdmin && <BillingButton intent="open-invoice">{problem.action}</BillingButton>
          }
        >
          {problem.text}
        </Notice>
      )}
    </>
  );
}
