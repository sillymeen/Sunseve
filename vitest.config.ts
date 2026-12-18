import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // Integration suites share one test database and clean global tables, so
    // they must not run at the same time.
    fileParallelism: false,
  },
});
