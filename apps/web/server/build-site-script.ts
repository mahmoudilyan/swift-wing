import { join } from 'node:path';
import { build } from 'vite';
import type { Plugin } from 'vite';

const moduleName = 'virtual:site-script';
const resolvedName = `\0${moduleName}`;
const folder = join(import.meta.dirname, '../app/site-script');

export async function buildSiteScript() {
  const built = await build({
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    build: {
      lib: { entry: join(folder, 'entry.ts'), formats: ['iife'], name: 'siteScript' },
      minify: true,
      target: 'es2021',
      write: false,
    },
  });
  const outputs = [built].flat().flatMap((result) => ('output' in result ? result.output : []));
  const code = outputs.map((file) => (file.type === 'chunk' ? file.code : '')).join('');
  return code.trim();
}

export function siteScript(): Plugin {
  return {
    name: 'swiftwing-site-script',
    resolveId: (id) => (id === moduleName ? resolvedName : undefined),
    async load(id) {
      return id === resolvedName
        ? `export default ${JSON.stringify(await buildSiteScript())};`
        : undefined;
    },
  };
}
