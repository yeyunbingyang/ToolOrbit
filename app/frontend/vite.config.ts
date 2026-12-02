import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode, command }) => {
  const webDev = mode === 'webui' && command === 'serve';
  const backendPort = Number(process.env.TOOLORBIT_DEV_BACKEND_PORT);
  if (webDev && (!Number.isInteger(backendPort) || backendPort < 1 || backendPort > 65535)) {
    throw new Error('请从 ToolOrbit 综合菜单选择 [6] 启动开发后端。');
  }
  const backendOrigin = `http://127.0.0.1:${backendPort}`;
  return {
    plugins: [
      react(),
      ...(mode === 'webui' ? [{
        name: 'toolorbit-webui-loading',
        apply: 'serve' as const,
        transformIndexHtml(html: string) {
          return html.replace(
            '<div id="root"></div>',
            '<div id="root"><p role="status">正在加载 ToolOrbit 开发页面。可在启动终端查看 Rust 核心的进度。</p></div>',
          );
        },
      }] : []),
    ],
    clearScreen: false,
    optimizeDeps: { entries: ['index.html'] },
    server: {
      watch: { ignored: ['**/app/backend/target/**', '**/.runtime/**', '**/.dev/**', '**/plugins/**'] },
      proxy: webDev ? {
        '^/api/(command|catalog/import|plugin/config|bookmarks)$': {
          target: backendOrigin,
          changeOrigin: true,
          bypass(request, response) {
            const devAuthority = `127.0.0.1:${request.socket.localPort}`;
            if (request.method === 'POST' && request.headers.host === devAuthority &&
                request.headers.origin === `http://${devAuthority}` &&
                request.headers['content-type'] === 'application/json') {
              request.headers.origin = backendOrigin;
              return;
            }
            response.writeHead(403).end('只接受本机开发页面的同源 JSON 请求。');
            return request.url;
          },
        },
      } : undefined,
    },
  };
});
