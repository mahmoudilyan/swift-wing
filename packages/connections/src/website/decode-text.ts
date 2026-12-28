const startLength = 2048;

function findCharset(bytes: Buffer, contentType: string | undefined) {
  const start = bytes.subarray(0, startLength).toString('latin1');
  return [contentType ?? '', start]
    .map((text) => /charset\s*=\s*["']?([\w-]{1,40})/i.exec(text)?.[1])
    .find((name) => name !== undefined);
}

export function decodeText(bytes: Buffer, contentType: string | undefined) {
  try {
    return new TextDecoder(findCharset(bytes, contentType) ?? 'utf-8').decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}
