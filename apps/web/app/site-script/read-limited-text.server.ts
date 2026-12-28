export async function readLimitedText({ body, headers }: Request, maximumBytes: number) {
  if (body === null || Number(headers.get('content-length') ?? 0) > maximumBytes) {
    return undefined;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > maximumBytes) {
      return undefined;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
