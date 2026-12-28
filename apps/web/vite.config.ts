import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';
import { siteScript } from './server/build-site-script.ts';

export default defineConfig({
  plugins: [siteScript(), reactRouter()],

  ssr: {
    noExternal: ['@clerk/react-router', '@swift-wing/ui'],
  },
});
