import { SignIn } from '@clerk/react-router';
import { Center } from '@mantine/core';

export function meta() {
  return [{ title: 'Sign in | Swiftwing' }];
}

export default function SignInPage() {
  return (
    <Center component="main" py="xl">
      <SignIn />
    </Center>
  );
}
