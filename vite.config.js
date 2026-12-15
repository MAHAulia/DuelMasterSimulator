import { defineConfig } from 'vite';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const publicCardsDir = fileURLToPath(new URL('./public/cards/', import.meta.url));

async function getCardAssetManifest() {
  const assets = [];
  const visit = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const filePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(filePath);
      } else if (/\.(webp|jpe?g|png)$/i.test(entry.name)) {
        assets.push(`/cards/${path.relative(publicCardsDir, filePath).split(path.sep).join('/')}`);
      }
    }
  };
  await visit(publicCardsDir);
  return assets.sort();
}

function cardAssetManifestPlugin() {
  return {
    name: 'card-asset-manifest',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (request.url?.split('?')[0] !== '/cards/asset-manifest.json') {
          next();
          return;
        }
        try {
          response.setHeader('Content-Type', 'application/json');
          response.setHeader('Cache-Control', 'no-store');
          response.end(JSON.stringify(await getCardAssetManifest()));
        } catch (error) {
          next(error);
        }
      });
    },
    async generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'cards/asset-manifest.json',
        source: JSON.stringify(await getCardAssetManifest())
      });
    }
  };
}

export default defineConfig({
  plugins: [cardAssetManifestPlugin()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001'
      }
    }
  }
});
