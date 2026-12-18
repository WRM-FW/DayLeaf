import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages 子路径部署：VITE_BASE_PATH=/DayLeaf/
// 迁 Cloudflare Pages / 自定义域名时设为 /
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH ?? '/',
});
