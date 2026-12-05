import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';

const workspaceFiles = {
  name: 'workspace-files',
  setup(build) {
    build.onResolve({ filter: /.*/ }, args => {
      const base = args.importer ? dirname(args.importer) : process.cwd();
      const path = resolve(base, args.path);
      return { path: extname(path) ? path : path + '.ts', namespace: 'workspace' };
    });
    build.onLoad({ filter: /.*/, namespace: 'workspace' }, args => ({
      contents: readFileSync(args.path),
      loader: ({ '.ts': 'ts', '.css': 'css' })[extname(args.path)] ?? 'dataurl',
    }));
  },
};

mkdirSync('dist/public', { recursive: true });
await build({
  entryPoints: [resolve('src/client/main.ts')],
  bundle: true,
  outfile: 'dist/public/client.js',
  target: 'es2020',
  minify: true,
  sourcemap: false,
  logLevel: 'info',
  plugins: [workspaceFiles],
});
await build({
  entryPoints: [resolve('src/client/specte.ts')],
  bundle: true,
  outfile: 'dist/public/specte.js',
  target: 'es2020',
  minify: true,
  plugins: [workspaceFiles],
});
writeFileSync('dist/public/specte.html', readFileSync('src/client/specte.html'));
// Both the LAN server and Android WebView serve a self-contained HTML entry.
const menuStyle = await build({
  entryPoints: [resolve('src/client/menus.css')],
  bundle: true,
  loader: { '.png': 'dataurl', '.ttf': 'dataurl' },
  minify: true,
  write: false,
  plugins: [workspaceFiles],
});
const html = readFileSync('src/client/index.html', 'utf8');
writeFileSync('dist/public/index.html', html.replace(
  '<!-- menu artwork -->', () => '<style>' + menuStyle.outputFiles[0].text + '</style>',
));
