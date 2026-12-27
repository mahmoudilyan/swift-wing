import { SignUp } from '@clerk/react-router';
import { AuthFormFallback } from '../components/auth-form-fallback.tsx';
import { AuthPage } from '../components/auth-page.tsx';
import { findLegalPages } from '../legal-pages.server.ts';
import type { Route } from './+types/sign-up';

export function meta() {
  return [{ title: 'Sign up | Swiftwing' }];
}

export function loader() {
  return { legalPages: findLegalPages() };
}

const formProps = {
  signInUrl: '/sign-in',
  fallback: <AuthFormFallback title="Create your account" fields={['name', 'email', 'password']} />,
};

export default function SignUpPage({ loaderData: { legalPages } }: Route.ComponentProps) {
  return (
    <AuthPage
      note={
        legalPages !== null && (
          <>
            By creating an account you accept the <a href={legalPages.termsUrl}>terms</a> and the{' '}
            <a href={legalPages.privacyUrl}>privacy policy</a>.
          </>
        )
      }
    >
      <SignUp {...formProps} />
    </AuthPage>
  );
}
