import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 构建产物输出到同 worktree 的 hrent-web/public/preview3d/
// 单文件内联，保证 dist/index.html 可用 file:// 独立打开
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  server: { port: 18094, strictPort: true, host: true },
  preview: { port: 18094, strictPort: true, host: true },
  build: {
    outDir: '../hrent-web/public/preview3d',
    emptyOutDir: true,
    target: 'es2018',
    cssCodeSplit: false
  }
});
