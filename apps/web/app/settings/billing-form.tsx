import { Button } from '@swift-wing/ui';
import type { ButtonProps } from '@swift-wing/ui';
import { Form, useNavigation } from 'react-router';
import { TextButton } from '../components/text-action.tsx';
import type { BillingIntent } from './billing-intent.ts';
import classes from './billing-form.module.css';

type BillingFormProps = { intent: BillingIntent; children: string };

function useIsSending(intent: BillingIntent) {
  return useNavigation().formData?.get('intent') === intent;
}

function useIsBusy() {
  return useNavigation().state !== 'idle';
}

export function BillingTextButton({ intent, children }: BillingFormProps) {
  return (
    <Form method="post" action="/settings/plan" preventScrollReset className={classes['inline']}>
      <TextButton type="submit" name="intent" value={intent} isDisabled={useIsBusy()}>
        {children}
      </TextButton>
    </Form>
  );
}

export function BillingButton({
  intent,
  children,
  isWide,
}: BillingFormProps & Pick<ButtonProps, 'isWide'>) {
  return (
    <Form method="post" action="/settings/plan" preventScrollReset>
      <Button
        type="submit"
        size="action"
        name="intent"
        value={intent}
        isBusy={useIsSending(intent)}
        isWide={isWide}
      >
        {children}
      </Button>
    </Form>
  );
}
