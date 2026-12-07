import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const nativeRequire = createRequire(import.meta.url), cache = new Map();
function load(filename) {
  filename = path.resolve(filename);
  if (cache.has(filename)) return cache.get(filename).exports;
  const module = { exports: {} }; cache.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const require = name => {
    // Child editors are unrelated to the permission-controlled entry points.
    if (/^\.\/(ProductCard|ProductForm|ProductImportPanel|PreparedCatalogImportPanel)$/.test(name)) return { [name.slice(2)]: () => null };
    if (name.startsWith('@/')) return load(path.resolve('src', name.slice(2)) + '.ts');
    if (name.startsWith('.')) return load(path.resolve(path.dirname(filename), name) + '.ts');
    return nativeRequire(name);
  };
  new Function('require', 'module', 'exports', code)(require, module, module.exports);
  return module.exports;
}
const { ProductsTab } = load('src/components/ProductsTab.tsx');
test('opções de lote dependem do superadmin, sem exigir configuração local', () => {
  const previous = process.env.NEXT_PUBLIC_LOCAL_PREPARER_IMPORT;
  delete process.env.NEXT_PUBLIC_LOCAL_PREPARER_IMPORT;
  try {
    const props = { catalogId: 'test', catalogLabel: 'Teste', products: [], onCategoriesChange() {}, onRenameCategory() {}, onSaveProduct() {}, onImportProduct() {}, onDeleteProduct() {}, onReorderProducts() {} };
    for (const isSuperAdmin of [false, undefined, true]) {
      const html = renderToStaticMarkup(React.createElement(ProductsTab, { ...props, isSuperAdmin }));
      assert.equal(html.includes('Importar do preparador'), isSuperAdmin === true);
      assert.equal(html.includes('Importar produtos'), isSuperAdmin === true);
      assert.ok(html.includes('+ Produto'));
    }
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_LOCAL_PREPARER_IMPORT;
    else process.env.NEXT_PUBLIC_LOCAL_PREPARER_IMPORT = previous;
  }
});
