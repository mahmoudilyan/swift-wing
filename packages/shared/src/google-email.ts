const googleMailDomains = new Set(['gmail.com', 'googlemail.com']);

export function toGoogleEmail(email: string): string | undefined {
  const at = email.lastIndexOf('@');
  if (!googleMailDomains.has(email.slice(at + 1))) {
    return email;
  }
  const name = email.slice(0, Math.max(0, at)).replace(/\+.*$/, '').replaceAll('.', '');
  return name === '' ? undefined : `${name}${email.slice(at)}`;
}
