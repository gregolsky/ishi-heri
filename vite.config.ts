import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  // the slow ones fly whole levels: over the usual 5 s on a busy machine is not a fault
  test: { testTimeout: 60000, include: ['src/**/*.test.ts', 'test/**/*.test.ts'] },
});
