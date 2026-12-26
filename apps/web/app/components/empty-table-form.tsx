import { Alert, Button, Stack, TextInput, Title } from '@mantine/core';
import { maximumNameLength } from '@swift-wing/shared';
import { Form, useNavigation } from 'react-router';

type EmptyTableFormProps = {
  error: string | undefined;
};

export function EmptyTableForm({ error }: EmptyTableFormProps) {
  const navigation = useNavigation();

  return (
    <Stack component="section" aria-labelledby="empty-title">
      <Title order={2} id="empty-title">
        Start with an empty table
      </Title>
      <Form method="post">
        <Stack align="flex-start">
          <TextInput
            label="Table name"
            maxLength={maximumNameLength}
            name="name"
            pattern=".*\S.*"
            required
            title="Enter a table name."
            w="100%"
          />
          {error !== undefined && (
            <Alert role="alert" color="red" title="We could not open the new table">
              {error}
            </Alert>
          )}
          <Button type="submit" variant="default" loading={navigation.state !== 'idle'}>
            Create empty table
          </Button>
        </Stack>
      </Form>
    </Stack>
  );
}
