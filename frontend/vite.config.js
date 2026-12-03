import {defineConfig} from 'vite';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({plugins:[tailwindcss()],base:process.env.VITE_BASE_PATH || '/',server:{proxy:{'/api':'http://127.0.0.1:5001'}}});
