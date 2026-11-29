import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['packages/*/src/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    globals: true,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
