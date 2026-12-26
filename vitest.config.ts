import { defineConfig } from 'vitest/config';

const timeouts = { hookTimeout: 60_000, testTimeout: 60_000 };

export default defineConfig({
  test: {
    allowOnly: false,
    projects: [
      {
        test: {
          ...timeouts,
          name: 'node',
          include: ['{apps,packages}/*/src/**/*.test.ts', 'tests/**/*.test.ts'],
        },
      },
      {
        test: {
          ...timeouts,
          name: 'dom',
          environment: 'jsdom',
          include: ['{apps,packages}/*/{app,src}/**/*.test.tsx'],
        },
      },
    ],
  },
});
