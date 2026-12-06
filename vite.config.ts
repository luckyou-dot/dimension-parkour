import { defineConfig } from 'vite';

export default defineConfig({
  // 相对路径：静态产物可直接部署到云服务器的任意子路径
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
