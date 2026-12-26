import { Anchor, Container, Stack, Text, Title } from '@mantine/core';

type ErrorPageProps = {
  isMissing: boolean;
};

export function ErrorPage({ isMissing }: ErrorPageProps) {
  return (
    <Container component="main" size="sm" py="xl">
      <Stack align="flex-start">
        <Title order={1}>{isMissing ? 'Page not found' : 'Something went wrong'}</Title>
        <Text>
          {isMissing
            ? 'This page does not exist, or it belongs to another organization.'
            : 'We could not load this page. Try again in a moment.'}
        </Text>
        <Anchor href="/">Go to the home page</Anchor>
      </Stack>
    </Container>
  );
}
