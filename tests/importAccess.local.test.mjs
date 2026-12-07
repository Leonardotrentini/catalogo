import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';

test('permissões reais: lote só para superadmin e cliente mantém cadastro manual', { skip: process.env.VESTO_LOCAL_DB_TESTS !== '1' }, async () => {
  const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#')).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname), 'Somente Supabase local');
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const id = randomUUID(), email = `permission-${id}@vesto.test`, password = randomUUID();
  let userId, catalogId;
  async function login(credentials) {
    const jar = new Map();
    const client = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: values => values.forEach(({ name, value }) => jar.set(name, value)) } });
    const result = await client.auth.signInWithPassword(credentials); assert.ifError(result.error);
    return { client, cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') };
  }
  const draft = { name: 'Teste de permissão temporário', category: 'Teste', qty: 0, price: '10,00', sizes: [], colors: [], images: [], videos: [], description: '' };
  const endpoint = 'http://127.0.0.1:3000/api/catalog/products/import';
  const call = (cookie = '', product) => fetch(endpoint, { method: product ? 'POST' : 'GET', headers: { cookie, 'Content-Type': 'application/json' }, ...(product ? { body: JSON.stringify({ catalogId, product }) } : {}) });
  try {
    assert.equal((await call()).status, 401);
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error); userId = created.data.user.id;
    const profile = await admin.from('profiles').insert({ id: userId, email, role: 'tenant', is_active: true }); assert.ifError(profile.error);
    const catalog = await admin.from('catalogs').insert({ slug: `permission-${id}`, owner_id: userId, brand: {}, colors: {}, is_published: false }).select('id').single(); assert.ifError(catalog.error); catalogId = catalog.data.id;
    const tenant = await login({ email, password });
    const tenantReady = await tenant.client.rpc('product_import_ready'); assert.ifError(tenantReady.error); assert.equal(tenantReady.data, false);
    assert.equal((await call(tenant.cookie)).status, 403);
    assert.equal((await call(tenant.cookie, draft)).status, 403);
    const promotion = await tenant.client.from('profiles').update({ role: 'super_admin' }).eq('id', userId).select('role'); assert.ifError(promotion.error); assert.equal(promotion.data.length, 0);
    const unchanged = await admin.from('profiles').select('role').eq('id', userId).single(); assert.equal(unchanged.data.role, 'tenant');
    const manual = await tenant.client.from('products').insert({ ...draft, catalog_id: catalogId }).select('id').single(); assert.ifError(manual.error);
    const forged = await tenant.client.from('products').insert({ ...draft, catalog_id: catalogId, prepared_data: { sourceId: 'auditoria/forjado' } });
    assert.equal(forged.error?.code, '42501', 'Data API deve bloquear origem forjada por tenant');
    const superadmin = await login(JSON.parse(fs.readFileSync('.local/acessos.json', 'utf8')));
    const adminReady = await superadmin.client.rpc('product_import_ready'); assert.ifError(adminReady.error); assert.equal(adminReady.data, true);
    assert.equal((await call(superadmin.cookie)).status, 200);
    const prepared = { ...draft, preparedData: { sourceId: 'lote-teste/produto-teste', batchId: 'lote-teste', client: 'Cliente fictício', variantMode: 'gallery', dimensions: '', composition: '', weight: '', colors: [], stockWasProvided: true }, volumeDiscounts: [{ minQty: 1, maxQty: 49, unitPrice: '10,00' }, { minQty: 50, maxQty: 100, unitPrice: '9,00' }] };
    const imported = await call(superadmin.cookie, prepared); assert.equal(imported.status, 200, await imported.clone().text());
    const saved = (await imported.json()).product;
    assert.ok(saved.id); assert.deepEqual(saved.preparedData, prepared.preparedData);
    assert.equal(saved.volumeDiscounts[1].maxQty, 100);
    const invalidTable = await call(superadmin.cookie, { ...prepared, preparedData: { ...prepared.preparedData, sourceId: 'lote-teste/invalido' }, volumeDiscounts: [] });
    assert.equal(invalidTable.status, 400, 'tabela removida deve ser recusada também no servidor');
    const ordinaryEdit = await tenant.client.from('products').update({ name: 'Editado pelo proprietário', prepared_data: saved.preparedData }).eq('id', saved.id).select('id');
    assert.ifError(ordinaryEdit.error); assert.equal(ordinaryEdit.data.length, 1);
    for (const prepared_data of [null, { ...saved.preparedData, sourceId: 'auditoria/alterado' }]) {
      const tampered = await tenant.client.from('products').update({ prepared_data }).eq('id', saved.id);
      assert.equal(tampered.error?.code, '42501', 'tenant não pode remover ou alterar origem');
    }
    assert.equal((await call(superadmin.cookie, prepared)).status, 400, 'mesma origem deve ser recusada pelo banco');
    const count = await admin.from('products').select('id', { count: 'exact', head: true }).eq('catalog_id', catalogId); assert.equal(count.count, 2, 'manual mais uma única importação');
    const inactive = await admin.from('profiles').update({ role: 'super_admin', is_active: false }).eq('id', userId); assert.ifError(inactive.error);
    const inactiveWrite = await tenant.client.from('products').update({ prepared_data: null }).eq('id', saved.id);
    assert.equal(inactiveWrite.error?.code, '42501');
    assert.equal((await call(tenant.cookie)).status, 403);
    assert.equal((await call(tenant.cookie, draft)).status, 403);
  } finally {
    if (catalogId) {
      const deleted = await admin.from('catalogs').delete().eq('id', catalogId); assert.ifError(deleted.error);
    }
    if (userId) { const deleted = await admin.auth.admin.deleteUser(userId); assert.ifError(deleted.error); }
  }
});
