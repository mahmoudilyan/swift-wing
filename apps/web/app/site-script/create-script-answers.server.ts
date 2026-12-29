import { createHash } from 'node:crypto';
import { collectPath, siteKeyPattern, siteScriptSettingsSchema } from '@swift-wing/shared';
import type { SiteScriptSettings } from '@swift-wing/shared';

type Known = { settings: SiteScriptSettings | null; readAt: number };
type ScriptAnswers = {
  code: string;
  loadSettings: (publicKey: string) => Promise<Response>;
  now: () => number;
};

const freshMs = 60_000;
const mostKnown = 5000;
const shared = {
  'content-type': 'text/javascript; charset=utf-8',
  'cross-origin-resource-policy': 'cross-origin',
};
const kept = { ...shared, 'cache-control': 'public, max-age=300' };

function sayMissing() {
  return new Response('// This website is not known here.\n', { status: 404, headers: kept });
}

export function writeScript(code: string, options: object) {
  const text = JSON.stringify(options).replaceAll(
    /[<\u2028\u2029]/g,
    (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return `(function(siteScriptOptions){${code}})(${text});\n`;
}

export function createScriptAnswers({ code, loadSettings, now }: ScriptAnswers) {
  const known = new Map<string, Known>();

  function remember(publicKey: string, settings: Known['settings']) {
    known.delete(publicKey);
    known.set(publicKey, { settings, readAt: now() });
    const oldest = known.keys().next();
    if (known.size > mostKnown && oldest.done !== true) {
      known.delete(oldest.value);
    }
    return settings;
  }

  async function ask(publicKey: string) {
    const response = await loadSettings(publicKey);
    if (response.status === 404) {
      return remember(publicKey, null);
    }
    if (!response.ok) {
      throw new Error(`The settings of a website could not be read: ${response.status}`);
    }
    return remember(publicKey, siteScriptSettingsSchema.parse(await response.json()));
  }

  async function findSettings(publicKey: string) {
    const last = known.get(publicKey);
    if (last !== undefined && now() - last.readAt < freshMs) {
      return last.settings;
    }
    try {
      return await ask(publicKey);
    } catch (error) {
      if (last === undefined) {
        throw error;
      }
      console.error(error);
      return last.settings;
    }
  }

  async function answer(
    request: Request,
    { appUrl, publicKey }: { appUrl: string; publicKey: string },
  ) {
    const settings = siteKeyPattern.test(publicKey) ? await findSettings(publicKey) : null;
    if (settings === null) {
      return sayMissing();
    }
    const body = writeScript(code, {
      ...settings,
      publicKey,
      collectUrl: new URL(collectPath, appUrl).href,
    });
    const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
    const headers = { ...kept, etag };
    return request.headers.get('if-none-match')?.includes(etag) === true
      ? new Response(null, { status: 304, headers })
      : new Response(body, { headers });
  }

  return async (request: Request, place: { appUrl: string; publicKey: string }) => {
    try {
      return await answer(request, place);
    } catch (error) {
      console.error(error);
      const headers = { ...shared, 'cache-control': 'no-store' };
      return new Response('// Swiftwing could not be reached.\n', { status: 503, headers });
    }
  };
}
