import { Show, SignInButton, SignUpButton, UserButton } from '@clerk/react-router';
import { Anchor, Button, Container, Group } from '@mantine/core';
import { Link } from 'react-router';

export function AppHeader() {
  return (
    <Container component="header" size="sm" py="md">
      <Group justify="space-between">
        <Anchor component={Link} to="/" c="inherit" fw={700}>
          Swiftwing
        </Anchor>
        <Group gap="xs">
          <Show when="signed-out">
            <SignInButton>
              <Button variant="default">Sign in</Button>
            </SignInButton>
            <SignUpButton>
              <Button>Sign up</Button>
            </SignUpButton>
          </Show>
          <Show when="signed-in">
            <UserButton />
          </Show>
        </Group>
      </Group>
    </Container>
  );
}
