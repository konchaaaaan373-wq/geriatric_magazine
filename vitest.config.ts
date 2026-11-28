import { defineConfig } from 'vitest/config';

// unit：DB不要。db：PostgreSQL（DATABASE_URL_TEST）が必要で、直列に実行する。
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      { test: { name: 'db', include: ['tests/db/**/*.test.ts'], fileParallelism: false, testTimeout: 30_000, hookTimeout: 60_000 } },
    ],
  },
});
