import { toolSlugs } from '@swift-wing/shared';
import type { ToolSlug } from '@swift-wing/shared';
import type { Page } from './fetch-page.ts';
import { belongsToPlatform } from './read-contacts.ts';
import { toolClues } from './tool-clues.ts';
import type { Clue } from './tool-clues.ts';
import type { DomainRecords, ToolSources } from './tool-sources.ts';

type Evidence = { page: string; tags: string; mail: readonly string[]; texts: readonly string[] };

const mostContainers = 3;
const noRecords: DomainRecords = { mail: [], texts: [] };
const sharedEnding = /^(?:ac|co|com|edu|gov|med|net|org|pub|sch)\.[a-z]{2}$/;
const libraryMark = 'copyright the closure library';
const headTags = /<(?:link|meta)\b[^<>]*>/g;
const hintMark = /\brel=["']?(?:dns-prefetch|preconnect)\b|content-security-policy/;

function readSource(text: string) {
  return text
    .toLowerCase()
    .replaceAll('&quot;', '"')
    .replaceAll('&#34;', '"')
    .replaceAll('\\/', '/')
    .replaceAll('\\"', '"');
}

function dropHints(source: string) {
  return source.replaceAll(headTags, (tag) => (hintMark.test(tag) ? '' : tag));
}

function readContainerIds(text: string) {
  const ids = [...text.matchAll(/["'=](GTM-[A-Z\d]{5,9})\b/g)].map(([, id = '']) => id);
  return [...new Set(ids)].slice(0, mostContainers);
}

function readOwnTags(text: string) {
  const source = readSource(text);
  const end = source.indexOf(libraryMark);
  return end === -1 ? source : source.slice(0, end);
}

function listNames(url: string) {
  const name = new URL(url).hostname.replace(/^www\./, '');
  const parent = name.split('.').slice(1).join('.');
  return [name, parent].filter(
    (one) => one.includes('.') && !sharedEnding.test(one) && !belongsToPlatform(one),
  );
}

async function readRecords(url: string, sources: ToolSources) {
  for (const name of listNames(url)) {
    const records = await sources.readRecords(name);
    if (records.mail.length + records.texts.length > 0) {
      return records;
    }
  }
  return noRecords;
}

function isIn(text: string, clue: Clue) {
  return typeof clue === 'string' ? text.includes(clue) : clue.test(text);
}

function isSeen(slug: ToolSlug, { mail, page, tags, texts }: Evidence) {
  const clues = toolClues[slug];
  const inPage = clues.page ?? [];
  return (
    inPage.some((clue) => isIn(page, clue)) ||
    (clues.tags ?? inPage).some((clue) => isIn(tags, clue)) ||
    (clues.mail ?? []).some((clue) => mail.some((host) => isIn(host, clue))) ||
    (clues.records ?? []).some((clue) => texts.some((text) => isIn(text, clue)))
  );
}

export async function findTools(
  { text, url }: Pick<Page, 'text' | 'url'>,
  sources: ToolSources | undefined,
): Promise<ToolSlug[]> {
  const [{ mail, texts }, tags] =
    sources === undefined
      ? [noRecords, []]
      : await Promise.all([
          readRecords(url, sources),
          Promise.all(readContainerIds(text).map((id) => sources.readTags(id))),
        ]);
  const evidence: Evidence = {
    page: dropHints(readSource(text)),
    tags: tags.map(readOwnTags).join('\n'),
    mail: mail.map((host) => `.${host.toLowerCase()}`),
    texts: texts.map((one) => one.toLowerCase()),
  };
  return toolSlugs.filter((slug) => isSeen(slug, evidence));
}
