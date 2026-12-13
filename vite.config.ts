import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { decodeSceneImage, discoverVerifiedScenes } from './src/lib/boardScenes';

// @ts-expect-error The existing isolated browser harness is plain JavaScript.
import { openChrome } from './tests/e2e/chrome.mjs';

declare const process: {
  env: { VITE_BASE?: string };
  getBuiltinModule(name: 'fs'): {
    readdirSync(dir: string): string[];
    readFileSync(file: string, encoding: 'utf8' | 'base64'): string;
  };
};
const fs = process.getBuiltinModule('fs');
const image = (path: string) => 'data:image/jpeg;base64,' + fs.readFileSync(path, 'base64');

export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'local-board-scenes',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('.jpg?scene')) return 'export default ' + JSON.stringify(image(id.split('?')[0]));
      },
    },
    {
      name: 'validate-board-scenes',
      apply: 'build',
      async buildStart() {
        const dir = this.environment.config.root + '/src/templates/';
        const files = (folder: string, ext: string, read: (path: string) => string) =>
          Object.fromEntries(
            fs
              .readdirSync(dir + folder)
              .filter((f) => f.endsWith(ext))
              .map((f) => [f, read(dir + folder + '/' + f)]),
          );
        const chrome = await openChrome();
        try {
          const page = await chrome.page('about:blank');
          const { errors } = await discoverVerifiedScenes(
            files('boards', '.json', (p) => fs.readFileSync(p, 'utf8')),
            files('assets', '.jpg', image),
            (url) => page.evaluate(decodeSceneImage, url),
          );
          if (errors.length) this.error(errors.join('\n'));
        } finally {
          await chrome.close();
        }
      },
    },
  ],
  test: { include: ['tests/unit/**/*.test.ts'] },
});
