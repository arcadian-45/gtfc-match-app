import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// GitHub Pages 하위 경로에서도 동작하도록 상대 경로(base: './')를 쓴다.
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: { target: ['es2020', 'safari14'], assetsInlineLimit: 0 },
});
