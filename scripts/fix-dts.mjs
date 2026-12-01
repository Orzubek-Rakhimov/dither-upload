// Post-processes the declarations tsc emits into dist/types so they resolve under
// moduleResolution "node16" / "nodenext" as well as "bundler":
//   - relative specifiers get explicit extensions ('./core/types' -> './core/types.js')
//   - every .d.ts gets a .d.cts twin (with '.cjs' specifiers) for `require` consumers,
//     because this package is "type": "module" and a .d.ts would otherwise be read as ESM.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist/types');

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (name.endsWith('.d.ts')) yield p;
  }
}

// `from '...'`, `import('...')`, and bare `import '...'`
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}(?:\/[^'"]*)?)\2/g;

function rewrite(source, file, ext) {
  return source.replace(SPECIFIER, (match, lead, quote, spec) => {
    if (/\.(c|m)?js$/.test(spec)) return match;
    const base = resolve(dirname(file), spec);
    let target;
    if (existsSync(`${base}.d.ts`)) target = `${spec}${ext}`;
    else if (existsSync(join(base, 'index.d.ts'))) target = `${spec.replace(/\/$/, '')}/index${ext}`;
    else throw new Error(`fix-dts: cannot resolve '${spec}' from ${file}`);
    return `${lead}${quote}${target}${quote}`;
  });
}

let count = 0;
for (const file of walk(root)) {
  const source = readFileSync(file, 'utf8');
  writeFileSync(file, rewrite(source, file, '.js'));
  writeFileSync(file.replace(/\.d\.ts$/, '.d.cts'), rewrite(source, file, '.cjs'));
  count++;
}
console.log(`fix-dts: rewrote ${count} declaration files (+ .d.cts twins) in ${root}`);
