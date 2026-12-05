import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, extname } from 'node:path';

// Keep the downloadable landing page self-contained when game artwork changes.
const bundle = await build({
  entryPoints: ['src/client/website-art.ts'], bundle: true, globalName: 'ArenaArt',
  format: 'iife', minify: true, write: false, target: 'es2020',
  plugins: [{ name: 'workspace-typescript', setup(builder) {
    builder.onResolve({filter: /.*/}, args => {
      const path = resolve(args.importer ? dirname(args.importer) : '.', args.path);
      return {path: extname(path) ? path : path + '.ts', namespace: 'workspace'};
    });
    builder.onLoad({filter: /.*/, namespace: 'workspace'}, async args =>
      ({contents: await readFile(args.path), loader: 'ts'}));
  }}],
});
const path = 'website/index.html';
const html = await readFile(path, 'utf8');
const marker = /<script id="arena-art">[\s\S]*?<\/script>/;
if (!marker.test(html)) throw Error('Missing arena-art script');
await writeFile(path, html.replace(marker, () =>
  '<script id="arena-art">' + bundle.outputFiles[0].text.replaceAll('</script', '<\\/script') + '</script>'));
