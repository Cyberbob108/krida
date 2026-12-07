import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.spec.ts'],
    testTimeout: 25000,
    hookTimeout: 25000,
  },
  plugins: [
    swc.vite({
      module: { type: 'es6' },
    }),
  ],
});
