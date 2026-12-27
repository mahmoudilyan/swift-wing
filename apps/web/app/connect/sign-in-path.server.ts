export function signInPath(signInId: string, action: 'account' | 'accounts' | 'cancel') {
  return `/connections/sign-ins/${encodeURIComponent(signInId)}/${action}`;
}
