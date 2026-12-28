import { SignIn } from '@clerk/react-router';
import { AuthFormFallback } from '../components/auth-form-fallback.tsx';
import { AuthPage } from '../components/auth-page.tsx';

export function meta() {
  return [{ title: 'Sign in | Swiftwing' }];
}

const formProps = {
  signUpUrl: '/sign-up',
  fallback: <AuthFormFallback title="Sign in" fields={['email']} />,
};

export default function SignInPage() {
  return (
    <AuthPage note="Forgot your password? We can email you a code instead.">
      <SignIn {...formProps} />
    </AuthPage>
  );
}
