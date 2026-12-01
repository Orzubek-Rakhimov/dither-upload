// Bundles the demos into self-contained HTML files:
//   demo/dist/index.html   Web Component demo
//   demo/dist/shadcn.html  React + shadcn/ui (Tailwind v4) demo
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const dist = join(here, 'dist');
const shadcnDir = join(here, 'shadcn');
mkdirSync(dist, { recursive: true });

const inlineScript = (js) => `<script type="module">${js.replace(/<\/script/g, '<\\/script')}</script>`;
const write = (name, html) => {
  writeFileSync(join(dist, name), html);
  console.log(`demo/dist/${name} (${(html.length / 1024).toFixed(1)} KB)`);
};

// The package and a shadcn app's `@/` alias resolve to local sources, like a real app's tsconfig paths.
const aliasPlugin = {
  name: 'demo-aliases',
  setup(b) {
    const pkg = {
      'dither-upload': join(root, 'src/index.ts'),
      'dither-upload/react': join(root, 'src/react/index.tsx'),
    };
    b.onResolve({ filter: /^(dither-upload(\/react)?|@\/.+)$/ }, (args) => {
      if (pkg[args.path]) return { path: pkg[args.path] };
      return b.resolve(`./${args.path.slice(2)}`, { resolveDir: shadcnDir, kind: args.kind });
    });
  },
};

const bundle = async (entry) =>
  (
    await build({
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      minify: true,
      write: false,
      target: 'es2020',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [aliasPlugin],
    })
  ).outputFiles[0].text;

// 1. Web Component demo
{
  const js = await bundle(join(here, 'main.ts'));
  const html = readFileSync(join(here, 'index.html'), 'utf8').replace(
    '<script type="module" src="./main.js"></script>',
    () => inlineScript(js),
  );
  write('index.html', html);
}

// 2. shadcn demo: Tailwind v4 CLI for the CSS, esbuild for the React app
{
  const require = createRequire(import.meta.url);
  const cliPkgPath = require.resolve('@tailwindcss/cli/package.json');
  const cliPkg = JSON.parse(readFileSync(cliPkgPath, 'utf8'));
  const cliBin = join(dirname(cliPkgPath), typeof cliPkg.bin === 'string' ? cliPkg.bin : Object.values(cliPkg.bin)[0]);
  const cssOut = join(dist, '.shadcn.css');
  execFileSync(process.execPath, [cliBin, '-i', join(shadcnDir, 'styles.css'), '-o', cssOut, '--minify'], {
    cwd: shadcnDir,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const css = readFileSync(cssOut, 'utf8');
  rmSync(cssOut);

  const js = await bundle(join(shadcnDir, 'main.tsx'));
  const html = readFileSync(join(shadcnDir, 'index.html'), 'utf8')
    .replace('<!--styles-->', () => `<style>${css}</style>`)
    .replace('<!--script-->', () => inlineScript(js));
  write('shadcn.html', html);
}
