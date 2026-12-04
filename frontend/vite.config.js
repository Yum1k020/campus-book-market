import {defineConfig} from 'vite';
import tailwindcss from '@tailwindcss/vite';
// JSX uses React's automatic runtime (no `import React` needed in each file).
// API_PROXY lets the dev server target an API on another port (default 127.0.0.1:5001).
export default defineConfig({
  plugins:[tailwindcss()],
  esbuild:{jsx:'automatic'},
  base:process.env.VITE_BASE_PATH || '/',
  server:{proxy:{'/api':process.env.API_PROXY || 'http://127.0.0.1:5001'}},
});
