import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

let user, profile, profileError, writes, ready = true, readinessError = null;
const client = {
  auth: { getUser: async () => ({ data: { user } }) },
  rpc: async () => ({ data: ready, error: readinessError }),
  from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: profile, error: profileError }) }),
};
globalThis.__importAccessTest = {
  createSupabaseServerClient: async () => client,
  upsertProduct: async (...args) => { writes.push(args); return { ...args[1], id: 12 }; },
};
const filename = new URL('../src/app/api/catalog/products/import/route.ts', import.meta.url);
let source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
source = source.replace(/import \{ (\w+) \} from "@\/lib\/supabase\/(server|catalog)";/g, 'const { $1 } = globalThis.__importAccessTest;');
const { GET, POST } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const draft = { name: 'Exemplo', category: 'Teste', price: '10,00', qty: 0, sizes: [], colors: [], images: [], videos: [], description: '' };
const request = (body = { catalogId: 'catalogo', product: draft, sortOrder: 4 }) => new Request('http://localhost/api/catalog/products/import', { method: 'POST', body: JSON.stringify(body) });

test('banco sem migrações completas bloqueia importação antes de qualquer gravação', async () => {
  user = { id: 'admin' }; profile = { role: 'super_admin', is_active: true }; profileError = null;
  try {
    for (const scenario of [{ data: false, error: null }, { data: null, error: { code: 'PGRST202' } }]) {
      ready = scenario.data; readinessError = scenario.error; writes = [];
      assert.equal((await GET()).status, 503);
      assert.equal((await POST(request())).status, 503);
      assert.equal(writes.length, 0);
    }
  } finally { ready = true; readinessError = null; }
});

test('importação recusa visitante, cliente, inativo e falha de perfil sem gravar dados', async () => {
  for (const scenario of [
    { user: null, profile: null, status: 401 },
    { user: { id: 'cliente', user_metadata: { role: 'super_admin' } }, profile: { role: 'tenant', is_active: true }, status: 403 },
    { user: { id: 'admin' }, profile: { role: 'super_admin', is_active: false }, status: 403 },
    { user: { id: 'admin' }, profile: null, status: 403 },
    { user: { id: 'admin' }, profile: { role: 'super_admin', is_active: true }, error: { message: 'falha' }, status: 403 },
  ]) {
    ({ user, profile } = scenario); profileError = scenario.error; writes = [];
    assert.equal((await GET()).status, scenario.status);
    assert.equal((await POST(request())).status, scenario.status);
    assert.equal(writes.length, 0);
  }
});

test('superadministrador ativo importa com o cliente autenticado e é revalidado a cada produto', async () => {
  user = { id: 'admin' }; profile = { role: 'super_admin', is_active: true }; profileError = null; writes = [];
  const access = await GET(); assert.equal(access.status, 200); assert.equal(access.headers.get('cache-control'), 'no-store');
  const result = await POST(request()); assert.equal(result.status, 200); assert.equal((await result.json()).product.id, 12);
  assert.equal(writes.length, 1); assert.equal(writes[0][3], client);
  assert.equal((await POST(request({ catalogId: 'catalogo', product: { ...draft, id: 5 } }))).status, 400);
  assert.equal((await POST(new Request('http://localhost', { method: 'POST', body: 'invalid' }))).status, 400);
  profile.role = 'tenant'; assert.equal((await POST(request())).status, 403); assert.equal(writes.length, 1);
});
