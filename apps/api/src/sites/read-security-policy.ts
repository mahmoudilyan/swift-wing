type Policy = ReadonlyMap<string, readonly string[]>;
type Wanted = { address: URL; pageOrigin: string };

export function readPolicies(texts: readonly string[]): Policy[] {
  return texts
    .flatMap((text) => text.split(','))
    .filter((text) => text.trim() !== '')
    .map((text) => {
      const directives = new Map<string, readonly string[]>();
      for (const part of text.split(';')) {
        const [name = '', ...sources] = part.trim().split(/\s+/);
        const key = name.toLowerCase();
        if (key !== '' && !directives.has(key)) {
          directives.set(key, sources);
        }
      }
      return directives;
    });
}

function readHostSource(source: string) {
  const [, scheme = '', host = '', port = '', path = ''] =
    /^(?:([a-z][a-z\d+.-]*):\/\/)?([^/:]+)(?::(\d+|\*))?(\/.*)?$/i.exec(source) ?? [];
  return { scheme: scheme.toLowerCase(), host: host.toLowerCase(), port, path };
}

function matchesPath(path: string, pathname: string) {
  return path.endsWith('/') ? pathname.startsWith(path) : path === '' || pathname === path;
}

function matchesHost(source: string, { hostname, pathname, port, protocol }: URL) {
  const wanted = readHostSource(source);
  const isHost = wanted.host.startsWith('*.')
    ? hostname.endsWith(wanted.host.slice(1))
    : hostname === wanted.host;
  return (
    isHost &&
    ['', 'http', protocol.slice(0, -1)].includes(wanted.scheme) &&
    ['*', port].includes(wanted.port) &&
    matchesPath(wanted.path, pathname)
  );
}

function allowsSource(source: string, { address, pageOrigin }: Wanted) {
  if (source === '*') {
    return true;
  }
  if (source.toLowerCase() === "'self'") {
    return address.origin === pageOrigin;
  }
  return /^https?:$/i.test(source)
    ? source.toLowerCase() === address.protocol || source.toLowerCase() === 'http:'
    : matchesHost(source, address);
}

function findSources(policy: Policy, names: readonly string[]) {
  const name = names.find((candidate) => policy.has(candidate));
  return name === undefined ? undefined : policy.get(name);
}

export function allowsSending(policies: readonly Policy[], wanted: Wanted) {
  return policies.every((policy) => {
    const sources = findSources(policy, ['connect-src', 'default-src']);
    return sources === undefined || sources.some((source) => allowsSource(source, wanted));
  });
}

export function allowsScript(
  policies: readonly Policy[],
  { nonce, ...wanted }: Wanted & { nonce: string | undefined },
) {
  return policies.every((policy) => {
    const sources = findSources(policy, ['script-src-elem', 'script-src', 'default-src']);
    if (sources === undefined || (nonce !== undefined && sources.includes(`'nonce-${nonce}'`))) {
      return true;
    }
    const isStrict = sources.includes("'strict-dynamic'");
    return !isStrict && sources.some((source) => allowsSource(source, wanted));
  });
}
