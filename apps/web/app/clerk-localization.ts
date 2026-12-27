const sharedWords = {
  createOrganization: { title: 'Name your workspace', formButtonSubmit: 'Create workspace' },
  dividerText: 'or',
  formFieldLabel__emailAddress: 'Work email',
  formFieldLabel__organizationName: 'Workspace name',
  formFieldLabel__password: 'Password',
  organizationList: { action__createOrganization: 'Make a new workspace' },
  signIn: {
    start: {
      title: 'Sign in',
      subtitle: '',
      actionText: 'New to Swiftwing?',
      actionLink: 'Create an account',
    },
  },
  signUp: {
    start: {
      title: 'Create your account',
      subtitle: '',
      actionText: 'Have an account?',
      actionLink: 'Sign in',
    },
  },
  taskChooseOrganization: {
    chooseOrganization: {
      title: 'Choose a workspace',
      subtitle: 'Join one you were invited to, or make a new one.',
      action__createOrganization: 'Make a new workspace',
    },
    createOrganization: {
      title: 'Name your workspace',
      subtitle: 'Lists and credits belong to the workspace. You can invite people later.',
      formFieldLabel__name: 'Workspace name',
      formFieldInputPlaceholder__name: '',
      formButtonSubmit: 'Create workspace',
    },
  },
};

export const signInWords = { ...sharedWords, formButtonPrimary: 'Sign in' };
export const signUpWords = { ...sharedWords, formButtonPrimary: 'Create account' };
