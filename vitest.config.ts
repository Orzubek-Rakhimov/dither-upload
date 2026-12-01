import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  test: { environment: 'jsdom' },
  resolve: {
    // So the shadcn registry components can be tested like they run in an app.
    alias: [
      { find: /^dither-upload$/, replacement: here('./src/index.ts') },
      { find: /^dither-upload\/react$/, replacement: here('./src/react/index.tsx') },
      { find: /^@\/(.*)$/, replacement: here('./demo/shadcn/') + '$1' },
    ],
  },
});
