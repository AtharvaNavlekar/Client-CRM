import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

function isPreviewNoHmrEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  const kService = (env.K_SERVICE || '').trim();
  const explicitEnv = (env.APP_ENV || env.DIALPULSE_ENV || '').trim().toLowerCase();
  return (
    kService.startsWith('ais-dev-') ||
    kService.startsWith('ais-pre-') ||
    explicitEnv === 'ai_studio_dev_preview' ||
    explicitEnv === 'ai_studio_shared_preview' ||
    env.DISABLE_HMR === 'true'
  );
}

const NO_WS_VITE_CLIENT_SOURCE = `// Preview client runtime when Vite WebSocket/HMR transport is disabled.
// Preserves standard Vite dev style injection and import.meta.hot API without opening any WebSocket.
const sheetsMap = new Map();

export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    if (style.parentNode) style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}

const hotDataMap = new Map();

export function createHotContext(ownerPath) {
  if (!hotDataMap.has(ownerPath)) {
    hotDataMap.set(ownerPath, {});
  }
  const noop = () => {};
  return {
    get data() {
      return hotDataMap.get(ownerPath);
    },
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}

export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const [pathnameAndQuery, hash = ''] = url.split('#');
  const [pathname, query = ''] = pathnameAndQuery.split('?');
  const nextQuery = query ? queryToInject + '&' + query : queryToInject;
  return pathname + '?' + nextQuery + (hash ? '#' + hash : '');
}

const BaseElement = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};
export class ErrorOverlay extends BaseElement {}
`;

function previewNoWebSocketClientPlugin(): Plugin {
  let disableWsClient = false;
  return {
    name: 'dialpulse-preview-no-ws-client',
    enforce: 'pre',
    apply: 'serve',
    configResolved(resolvedConfig) {
      disableWsClient =
        resolvedConfig.server.ws === false || resolvedConfig.server.hmr === false;
    },
    load(id) {
      if (!disableWsClient) return null;
      const normalized = id.replace(/\\/g, '/').split('?')[0];
      if (
        normalized === '/@vite/client' ||
        normalized.endsWith('/vite/dist/client/client.mjs')
      ) {
        return NO_WS_VITE_CLIENT_SOURCE;
      }
      return null;
    },
  };
}

export default defineConfig(({ mode }) => {
  const isProd = mode === 'production';
  const disableHmrAndWs = isPreviewNoHmrEnvironment(process.env);
  return {
    plugins: [previewNoWebSocketClientPlugin(), react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      // In production: hardened output, disable client sourcemaps to prevent source exposure.
      // In development: reasonable debugging enabled.
      sourcemap: isProd ? false : true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (id.includes('node_modules/recharts/') || id.includes('node_modules/d3-') || id.includes('node_modules/victory-vendor/')) {
              return 'vendor-charts';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // In AI Studio preview (or DISABLE_HMR=true), disable both HMR and Vite's
      // standalone WebSocket server (port 24678) since the HTTPS reverse proxy
      // does not expose auxiliary HMR ports. Preserve standard HMR in local dev.
      ...(disableHmrAndWs
        ? {
            hmr: false,
            ws: false,
            watch: null,
          }
        : {}),
      proxy: {
        '/api': {
          target: 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
  };
});
