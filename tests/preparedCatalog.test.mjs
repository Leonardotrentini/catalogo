import test from 'node:test';
import assert from 'node:assert/strict';
import { moduleUrl } from './loadTs.mjs';
import { zipFiles } from './zipFixture.mjs';
const { parsePreparedCatalog, readPreparedZip } = await import(await moduleUrl('src/lib/preparedCatalog.ts'));
const { unitPriceForQty, hasConfirmedPriceForQty, normalizeVolumeDiscounts } = await import(await moduleUrl('src/lib/pricing.ts'));
const { quantityPriceRanges } = await import(await moduleUrl('src/lib/quantityPriceRanges.ts'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jQ9sAAAAASUVORK5CYII=', 'base64');
const product = () => ({ sourceId: 'lote/produto', name: 'Toalha de teste', category: 'Toalhas', description: '', variantMode: 'colors', colors: ['Lilás'], stock: null, dimensions: '', composition: '', weight: '420 g', priceTiers: [{ minQty: 1, maxQty: 49, unitPrice: '13,80' }, { minQty: 50, maxQty: 99, unitPrice: '12,90' }, { minQty: 100, maxQty: 1000, unitPrice: '10,50' }], images: [{ file: 'images/produto.png', color: 'Lilás', isCover: true }] });
function archive(p = product(), extras = [], path = 'images/produto.png') {
  const manifest = { schema: 'vesto.prepared-catalog.v1', automaticPublish: false, batchId: 'lote', client: 'Cliente teste', products: [p], excludedProducts: [] };
  const bytes = zipFiles([{ name: 'catalogo.json', data: Buffer.from(JSON.stringify(manifest)) }, { name: path, data: png }, ...extras]);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
test('importa o ZIP real do exportador, preserva imagens, origem, preços e campos vazios', async () => {
  const pack = parsePreparedCatalog(archive()), row = pack.rows[0];
  assert.equal(pack.client, 'Cliente teste');
  assert.equal(row.draft.preparedData.sourceId, 'lote/produto');
  assert.equal(row.draft.preparedData.weight, '420 g');
  assert.equal(row.draft.description, '');
  assert.equal(row.draft.qty, 0);
  assert.equal(row.draft.preparedData.stockWasProvided, false);
  assert.deepEqual(Buffer.from(await row.photos[0].file.arrayBuffer()), png);
  assert.deepEqual(row.draft.volumeDiscounts, product().priceTiers);
  assert.equal(row.photos[0].isCover, true);
});
test('mantém as fronteiras dos preços e bloqueia quantidades não confirmadas', () => {
  const { draft } = parsePreparedCatalog(archive()).rows[0];
  for (const [qty, price] of [[1, 13.8], [49, 13.8], [50, 12.9], [99, 12.9], [100, 10.5], [1000, 10.5]]) {
    assert.equal(unitPriceForQty(draft, qty), price); assert.equal(hasConfirmedPriceForQty(draft, qty), true);
  }
  assert.equal(hasConfirmedPriceForQty(draft, 1001), false);
  assert.notEqual(unitPriceForQty(draft, 1001), 10.5);
  assert.equal(quantityPriceRanges(draft.price, draft.volumeDiscounts).at(-1).label, '100 a 1000 unidades');
  assert.equal(normalizeVolumeDiscounts(draft.volumeDiscounts).at(-1).maxQty, 1000);
  assert.equal(unitPriceForQty({ price: '13,80', volumeDiscounts: [{ minQty: 100, unitPrice: '10,50' }] }, 1001), 10.5);
});
test('rejeita corrupção, arquivos extras, limites sobrepostos, imagem ausente e capa ausente', () => {
  const corrupt = new Uint8Array(archive()); corrupt[50] ^= 1;
  assert.throws(() => readPreparedZip(corrupt.buffer));
  assert.throws(() => parsePreparedCatalog(archive(product(), [{ name: 'images/extra.png', data: png }])));
  const overlap = product(); overlap.priceTiers[1].minQty = 49;
  assert.throws(() => parsePreparedCatalog(archive(overlap)), /sobreposição/);
  const missing = product(); missing.images[0].file = 'images/ausente.png';
  assert.throws(() => parsePreparedCatalog(archive(missing)), /ausente/);
  const noCover = product(); noCover.images[0].isCover = false;
  assert.throws(() => parsePreparedCatalog(archive(noCover)), /capa/);
  assert.throws(() => readPreparedZip(archive(product(), [], '../image.png')), /inesperado|inválido/);
});
test('estampas sortidas não se transformam em seletor de cores', () => {
  const p = product(); p.variantMode = 'assorted-prints'; p.colors = []; p.images[0].color = null;
  const row = parsePreparedCatalog(archive(p)).rows[0];
  assert.deepEqual(row.draft.colors, []); assert.equal(row.draft.preparedData.variantMode, 'assorted-prints');
});

test('soma as variantes do shorts e recalcula o mínimo após remover uma linha', async () => {
  const { minimumOrderShortfall } = await import(await moduleUrl('src/lib/pricing.ts'));
  const p = product();
  Object.assign(p, { minimumOrderQuantity: 10, minimumOrderScope: 'product', sizes: ['P','M','G','GG'],
    priceTiers: [{minQty:10,maxQty:19,unitPrice:'33,90'},{minQty:20,maxQty:null,unitPrice:'30,90'}] });
  const shorts = { ...parsePreparedCatalog(archive(p)).rows[0].draft, id: 1 };
  const cart = [{ productId: 1, color: 'Preto', size: 'M', qty: 6 }, { productId: 1, color: 'Verde', size: 'G', qty: 3 }, { productId: 2, qty: 12 }];
  assert.equal(minimumOrderShortfall(shorts, cart), 1);
  cart[1].qty = 4;
  assert.equal(minimumOrderShortfall(shorts, cart), 0);
  cart[1].qty = 3;
  cart.push({ productId: 1, qty: 1 });
  assert.equal(minimumOrderShortfall(shorts, cart), 0);
  cart.pop();
  assert.equal(minimumOrderShortfall(shorts, cart), 1);
  for (const [qty, price] of [[10,33.9],[19,33.9],[20,30.9]]) {
    assert.ok(hasConfirmedPriceForQty(shorts, qty));
    assert.equal(unitPriceForQty(shorts, qty), price);
  }
});

test('preserva a grade infantil e separa modelos de mesmo tamanho no pedido', async () => {
  const { formatOrderLines } = await import(await moduleUrl('src/lib/whatsappOrder.ts'));
  const p = { ...product(), variantMode: 'assorted-model-choice', models: ['Menina','Menino'], sizes: ['1','2','3','4','6','8'] };
  const { draft } = parsePreparedCatalog(archive(p)).rows[0];
  assert.deepEqual(draft.sizes, p.sizes);
  const cart = draft.preparedData.models.map(model => ({ productId: 1, name: p.name, colorName: '', model, size: '4', qty: 1 }));
  cart[1].qty = 2;
  assert.match(formatOrderLines(cart), /Menina: 4×1\nMenino: 4×2/);
});

test('o tom manual prevalece sobre a sugestão sem mudar a chave da variante', async () => {
  const { displayTone, confirmedColor } = await import(await moduleUrl('src/lib/colorSwatches.ts'));
  const p = product();
  p.colors = ['Azul Marinho', 'Preto'];
  p.images[0].color = p.colors[0];
  const key = confirmedColor('Azul Marinho').hex;
  const original = parsePreparedCatalog(archive(p)).rows[0].draft;
  assert.equal(displayTone(original, key), '#142044');
  assert.equal(displayTone(original, original.colors[1]), '#1a1a1a');
  p.colorSwatches = { 'Azul Marinho': '#102030' };
  const updated = parsePreparedCatalog(archive(p)).rows[0].draft;
  assert.deepEqual(updated.colors, original.colors);
  assert.equal(displayTone(updated, key), '#102030');
  p.colorSwatches['Azul Marinho'] = 'inválido';
  assert.throws(() => parsePreparedCatalog(archive(p)), /Tom de cor/);
});
test('público do pacote é independente da categoria e aceita lotes anteriores', async () => {
  const { inferAudience } = await import(await moduleUrl('src/lib/audience.ts'));
  for (const audience of ['Feminino', 'Masculino', 'Unissex', 'Infantil', 'Não definido', undefined]) {
    const { draft } = parsePreparedCatalog(archive({ ...product(), category: 'Shorts', audience })).rows[0];
    assert.equal(draft.preparedData.audience, audience);
    assert.equal(draft.category, 'Shorts');
  }
  assert.throws(() => parsePreparedCatalog(archive({ ...product(), audience: 'inválido' })), /Público/);
  assert.equal(inferAudience('Blusa', 'Cropped Feminino'), 'Feminino');
  assert.equal(inferAudience('Shorts Masculino', 'Shorts'), 'Masculino');
  assert.equal(inferAudience('Camiseta Unissex', 'Camisetas'), 'Unissex');
  assert.equal(inferAudience('Conjunto Infantil', 'Praia'), 'Infantil');
  assert.equal(inferAudience('Camiseta rosa', 'Camisetas'), '');
});

test('kits usam totais fechados em carrinho misto e recusam lacunas', async () => {
  const {cartGrandTotal, pricingQuantity, lineTotalForProduct}=await import(await moduleUrl('src/lib/pricing.ts'));
  const options=[1,2,3,4,5,10].map((qty,i)=>({qty,total:['550,00','1059,00','1549,00','2030,00','2500,00','4798,00'][i]}));
  const input={...product(),variantMode:'gallery',priceTiers:[],kit:{units:20,contents:'20 conjuntos',options}};
  const p={...parsePreparedCatalog(archive(input)).rows[0].draft,id:1};
  for(const {qty,total} of options){
    const cart=[{productId:1,qty},{productId:2,qty:7,price:'12,00'}];
    assert.equal(pricingQuantity(p,cart),qty);
    assert.equal(hasConfirmedPriceForQty(p,qty),true);
    assert.equal(cartGrandTotal(cart,[p]),Number(total.replace(',','.'))+84);
  }
  for(const qty of [0,1.5,6,7,8,9,11]){
    assert.equal(hasConfirmedPriceForQty(p,qty),false);
    assert.throws(()=>lineTotalForProduct(p,qty));
  }
  for (const bad of [[],[options[0],options[0]],[{qty:1,total:'0'}]]) {
    assert.throws(()=>parsePreparedCatalog(archive({...input,kit:{...input.kit,options:bad}})));
  }
});
