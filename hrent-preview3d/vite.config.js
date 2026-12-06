import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// [ROUND3-FIX] 单一出口：直接构建到 hrent-web/static/preview3d/
// 原来的 public/preview3d 不被 webpack 拷贝，导致“构建产物”与“实际托管产物”双副本漂移。
// static/ 会被 webpack CopyWebpackPlugin 拷进 dist/static/，Spring 再从 /web/static/ 提供。
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  server: { port: 18094, strictPort: true, host: true },
  preview: { port: 18094, strictPort: true, host: true },
  build: {
    outDir: '../hrent-web/static/preview3d',
    emptyOutDir: true,
    target: 'es2018',
    cssCodeSplit: false
  }
});
