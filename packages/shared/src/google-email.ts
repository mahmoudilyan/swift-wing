const googleMailDomains = new Set(['gmail.com', 'googlemail.com']);

function readGoogleName(email: string) {
  return email
    .slice(0, Math.max(0, email.lastIndexOf('@')))
    .replace(/\+.*$/, '')
    .replaceAll('.', '');
}

function readGoogleDomain(email: string) {
  const domain = email.slice(email.lastIndexOf('@') + 1);
  return googleMailDomains.has(domain) ? domain : undefined;
}

export function toGoogleEmail(email: string): string | undefined {
  const domain = readGoogleDomain(email);
  if (domain === undefined) {
    return email;
  }
  const name = readGoogleName(email);
  return name === '' ? undefined : `${name}@${domain}`;
}

export function readMailbox(email: string): string {
  const name = readGoogleDomain(email) === undefined ? '' : readGoogleName(email);
  return name === '' ? email : `${name}@gmail.com`;
}
