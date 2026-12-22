/**
 * Builds the app into `dist/`. `--mode gallery` instead builds the component
 * gallery, which is for tests and is never part of the app.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));

/**
 * Security spec §10.2. Pages can't send headers (C-503), so the policy is in
 * the page. `connect-src` stays at 'self' until the HTTP Request node arrives
 * in Phase 2, when it becomes `https:`.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function policy(): Plugin {
  return {
    name: 'nexus-policy',
    apply: 'build', // The development server needs inline styles and a socket.
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
        injectTo: 'head-prepend',
      },
    ],
  };
}

/** Writes `sw.js` with the exact list of files that make up this version. */
function offline(): Plugin {
  return {
    name: 'nexus-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const publicDir = join(here, 'public');
      const hash = createHash('sha256');
      const files = new Set<string>();
      for (const name of readdirSync(publicDir).sort()) {
        files.add(name);
        hash.update(name).update(readFileSync(join(publicDir, name)));
      }
      for (const [name, item] of Object.entries(bundle).sort(([a], [b]) => (a < b ? -1 : 1))) {
        if (name.endsWith('.map')) continue;
        files.add(name);
        hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
      }
      files.add('index.html');
      const template = readFileSync(join(here, 'sw.template.js'), 'utf8');
      const page = readFileSync(join(here, 'index.html'), 'utf8');
      hash.update(template).update(page).update(CONTENT_SECURITY_POLICY);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__VERSION__', hash.digest('hex').slice(0, 16))
          .replace('/* __FILES__ */', [...files].map((f) => JSON.stringify(`./${f}`)).join(', ')),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const gallery = mode === 'gallery';
  return {
    root: here,
    define: {
      __APP_VERSION__: JSON.stringify(
        (JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')) as { version: string })
          .version,
      ),
    },
    base: './', // Works at any address, so the app can move to its own origin (D-050).
    plugins: gallery ? [policy()] : [policy(), offline()],
    build: {
      target: 'safari17',
      outDir: gallery ? 'dist-gallery' : 'dist',
      emptyOutDir: true,
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
      rolldownOptions: { input: join(here, gallery ? 'gallery.html' : 'index.html') },
    },
  };
});
