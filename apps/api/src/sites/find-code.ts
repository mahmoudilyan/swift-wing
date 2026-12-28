import { siteScriptParameter, siteScriptPath } from '@swift-wing/shared';
import type { InstallProblem } from '@swift-wing/shared';
import { listTags, removeHidden } from './read-html.ts';
import type { ScriptTag } from './read-html.ts';

export type FoundCode =
  | { problem: InstallProblem; isFailure: boolean }
  | { problem: null; address: URL | null; nonce: string | undefined; waitsForConsent: boolean };

type OwnTag = { tag: ScriptTag; address: URL; publicKey: string | null };

const runningTypes = ['', 'application/javascript', 'module', 'text/javascript'];
const tagManager = /googletagmanager\.com\/gtm\.js|\bGTM-[A-Z\d]{4,10}\b/;

function readOwnTag(tag: ScriptTag, page: string): OwnTag[] {
  const sources = [...tag].filter(([name]) => name === 'src' || name.endsWith('-src'));
  return sources.flatMap(([, value]) => {
    const address = URL.parse(value, page);
    return address?.pathname === siteScriptPath
      ? [{ tag, address, publicKey: address.searchParams.get(siteScriptParameter) }]
      : [];
  });
}

function describeAbsence(html: string, tags: readonly OwnTag[]): FoundCode {
  if (tags.some(({ publicKey }) => publicKey !== null)) {
    return { problem: 'other_key', isFailure: true };
  }
  return tagManager.test(html)
    ? { problem: 'tag_manager', isFailure: false }
    : { problem: 'code_missing', isFailure: true };
}

export function findCode(text: string, page: string, publicKey: string): FoundCode {
  const html = removeHidden(text, '<!--', '-->');
  const tags = listTags(html, 'script').flatMap((tag) => readOwnTag(tag, page));
  const [own, ...others] = tags.filter((tag) => tag.publicKey === publicKey);
  if (others.length > 0) {
    return { problem: 'code_twice', isFailure: true };
  }
  if (own !== undefined) {
    const { address, tag } = own;
    const type = tag.get('type')?.trim().toLowerCase() ?? '';
    const waitsForConsent = !tag.has('src') || !runningTypes.includes(type);
    return { problem: null, address, nonce: tag.get('nonce'), waitsForConsent };
  }
  return html.includes(`${siteScriptParameter}=${publicKey}`)
    ? { problem: null, address: null, nonce: undefined, waitsForConsent: false }
    : describeAbsence(html, tags);
}
