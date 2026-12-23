import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { serviceWorker } from './build-sw';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const now = new Date();
const p = (n: number) => String(n).padStart(2, '0');
const buildId = `${String(now.getUTCFullYear()).slice(2)}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}.${p(now.getUTCHours())}${p(now.getUTCMinutes())}`;

// GitHub Pages 하위 경로에서도 동작하도록 상대 경로(base: './')를 쓴다.
export default defineConfig({
  base: './',
  plugins: [preact(), serviceWorker(pkg.version)],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(buildId),
  },
  build: { target: ['es2020', 'safari14'], assetsInlineLimit: 0 },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
});
