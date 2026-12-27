import { maximumNameLength } from '@swift-wing/shared';
import { Button, Notice, TextField } from '@swift-wing/ui';
import { Form, useNavigation } from 'react-router';
import classes from './form-part.module.css';

type EmptyListFormProps = {
  error: string | undefined;
};

export function EmptyListForm({ error }: EmptyListFormProps) {
  const isBusy = useNavigation().state !== 'idle';
  return (
    <section aria-labelledby="empty-title" className={classes['root']}>
      <h2 id="empty-title">Start with an empty list</h2>
      <Form method="post" className={classes['root']}>
        <TextField
          label="List name"
          maxLength={maximumNameLength}
          name="name"
          pattern=".*\S.*"
          required
          title="Enter a list name."
        />
        {error !== undefined && (
          <Notice isAnnounced title="We could not open the new list">
            {error}
          </Notice>
        )}
        <Button type="submit" isBusy={isBusy}>
          {isBusy ? 'Creating list' : 'Create empty list'}
        </Button>
      </Form>
    </section>
  );
}
