import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { electrumBridgePlugin } from './server/electrumBridge.ts';

export default defineConfig(({ mode }) => {
  // The repo this build links to. The Pages workflow passes its own (owner/name), so a fork links to
  // itself; locally it comes from .env.local, else upstream. Pages serves https://<owner>.github.io/<name>/.
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const repo = (process.env.VITE_GITHUB_REPO = env.VITE_GITHUB_REPO || 'callebtc/keyhole');
  const [owner, name] = repo.split('/');
  process.env.VITE_SITE_URL = env.VITE_SITE_URL || `https://${owner.toLowerCase()}.github.io/${name}/`;

  return {
    // GitHub Pages serves the site from /keyhole/; local dev and preview stay at the root.
    base: process.env.BASE_PATH ?? '/',
    plugins: [react(), electrumBridgePlugin()],
    server: { port: 5199, strictPort: true },
    preview: { port: 5199, strictPort: true },
    // noble/scure crypto is most of the bundle; it's one-time and cached
    build: { chunkSizeWarningLimit: 900 },
  };
});
