import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
const cache = new Map();
const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vesto-test-modules-'));
export async function moduleUrl(filename) {
  filename = path.resolve(filename);
  if (cache.has(filename)) return cache.get(filename);
  const output = path.join(directory, path.relative(path.resolve('src'), filename).replace(/\.ts$/, '.mjs'));
  const url = pathToFileURL(output).href;
  cache.set(filename, url);
  let source = ts.transpileModule(await fs.readFile(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const match of [...source.matchAll(/from\s*["']([^"']+)["']/g)]) {
    const dependency = match[1];
    if (!dependency.startsWith('.') && !dependency.startsWith('@/')) continue;
    const resolved = dependency.startsWith('@/') ? path.resolve('src', dependency.slice(2)) : path.resolve(path.dirname(filename), dependency);
    source = source.replace(match[0], `from "${await moduleUrl(resolved + '.ts')}"`);
  }
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, source);
  return url;
}
