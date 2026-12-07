import test from 'node:test';
import assert from 'node:assert/strict';
import { moduleUrl } from './loadTs.mjs';
const { parseProductText } = await import(await moduleUrl('src/lib/productImport.ts'));
const { duplicateProductDraft } = await import(await moduleUrl('src/lib/categories.ts'));
const { priceTableError } = await import(await moduleUrl('src/lib/priceTable.ts'));
const { hasConfirmedPriceForQty } = await import(await moduleUrl('src/lib/pricing.ts'));
const parsed = () => parseProductText('TOALHA EXEMPLO\n1 a 49 unidades: R$ 13,80 cada.\n50 a 99 unidades: R$ 12,90 cada.\n100 a 1000 unidades: R$ 10,50 cada.', 'exemplo').product;
test('TXT preserva toda a cobertura e cópia mantém limites sem repetir origem', () => {
  const original = { ...parsed(), id: 1, preparedData: { sourceId: 'lote/exemplo' } };
  const copy = duplicateProductDraft(original);
  assert.equal(copy.preparedData, undefined);
  for (const product of [original, copy, parsed()]) {
    assert.equal(priceTableError(product), null);
    for (const qty of [1, 49, 50, 99, 100, 1000]) assert.equal(hasConfirmedPriceForQty(product, qty), true);
    assert.equal(hasConfirmedPriceForQty(product, 1001), false);
    assert.equal(hasConfirmedPriceForQty(product, 0), false);
  }
});
test('remoção da faixa base, lacunas, sobreposição e remoção total são recusadas antes de salvar', () => {
  const original = parsed();
  for (const volumeDiscounts of [[], original.volumeDiscounts.slice(1), original.volumeDiscounts.slice(0, 1).concat(original.volumeDiscounts.slice(2)), original.volumeDiscounts.map((t, i) => i === 1 ? { ...t, minQty: 49 } : t)]) {
    assert.ok(priceTableError({ ...original, volumeDiscounts }, true));
  }
  assert.ok(priceTableError({ ...original, preparedData: { sourceId: 'lote/exemplo' }, volumeDiscounts: [] }));
});
test('preço manual legado continua livre e limite pode ser ampliado explicitamente sem lacunas', () => {
  assert.equal(hasConfirmedPriceForQty({ price: '10,00', volumeDiscounts: [] }, 10001), true);
  const original = parsed(); original.volumeDiscounts.at(-1).maxQty = undefined;
  assert.equal(priceTableError(original), null);
  assert.equal(hasConfirmedPriceForQty(original, 10001), true);
});
