import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

fs.mkdirSync(distDir, { recursive: true });

const nodeBanner = {
  js: "import { createRequire as __wrCreateRequire } from 'node:module'; const require = __wrCreateRequire(import.meta.url);",
};

async function buildNodeBundles() {
  await Promise.all([
    esbuild.build({
      entryPoints: [path.join(rootDir, 'src/server/index.mjs')],
      outfile: path.join(distDir, 'server.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      banner: nodeBanner,
    }),
    esbuild.build({
      entryPoints: [path.join(rootDir, 'src/core/hook-entry.mjs')],
      outfile: path.join(distDir, 'hook.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
    }),
    esbuild.build({
      entryPoints: [path.join(rootDir, 'src/cli/index.mjs')],
      outfile: path.join(distDir, 'cli.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
    }),
  ]);
}

async function buildUiHtml() {
  const uiRes = await esbuild.build({
    entryPoints: [path.join(rootDir, 'src/ui/main.js')],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2020',
    minify: true,
  });

  const jsCode = uiRes.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const cssCode = fs.readFileSync(path.join(rootDir, 'src/ui/styles.css'), 'utf8').replace(/<\/style/gi, '<\\/style');
  const template = fs.readFileSync(path.join(rootDir, 'src/ui/index.html'), 'utf8');

  const bundledHtml = template
    .replace('<!-- INLINE_STYLES -->', () => `<style>\n${cssCode}\n</style>`)
    .replace('<!-- INLINE_SCRIPT -->', () => `<script>\n${jsCode}\n</script>`);

  const htmlTagCount = (bundledHtml.match(/<html\b/gi) || []).length;
  if (htmlTagCount !== 1) {
    throw new Error(`Expected 1 <html> tag in bundled ui.html, found ${htmlTagCount}`);
  }
  const scriptMatch = bundledHtml.match(/<script>([\s\S]*)<\/script>/);
  if (!scriptMatch) {
    throw new Error('Missing inline <script> in bundled ui.html');
  }
  // Verify bundled JS parses cleanly before writing dist/ui.html
  new Function(scriptMatch[1]);

  fs.writeFileSync(path.join(distDir, 'ui.html'), bundledHtml, 'utf8');
}

async function main() {
  await buildNodeBundles();
  await buildUiHtml();
  process.stdout.write('Built dist/{server.mjs,hook.mjs,cli.mjs,ui.html}\n');
}

main().catch((err) => {
  process.stderr.write(`${err?.stack || err}\n`);
  process.exit(1);
});
