import { SignUp } from '@clerk/react-router';
import { Center } from '@mantine/core';

export function meta() {
  return [{ title: 'Sign up | Swiftwing' }];
}

export default function SignUpPage() {
  return (
    <Center component="main" py="xl">
      <SignUp />
    </Center>
  );
}
