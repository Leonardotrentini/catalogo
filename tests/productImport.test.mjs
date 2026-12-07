import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const source = fs.readFileSync(new URL("../src/lib/productImport.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { parseProductText, colorFromFilename } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

test("Cíntia usa os três preços e não inclui a nota sobre a sobreposição", () => {
  const parsed = parseProductText(`TOALHA CÍNTIA
PREÇOS POR UNIDADE — VENDA NO ATACADO
1 a 49 unidades: R$ 13,80 cada.
50 a 100 unidades: R$ 12,90 cada.
100 a 1000 unidades: R$ 10,50 cada.
Atenção: a imagem inclui 100 unidades em duas faixas.
Fonte: arquivo.jpeg.
CARACTERÍSTICAS
Medidas: 68 cm de largura x 1,25 m de comprimento.
Composição do tecido: não informada nas imagens examinadas.
Peso/gramatura: não informado.
Fonte das medidas: foto.jpeg.
SOBRE ESTA EXTRAÇÃO
Os preços são os anunciados nas artes.`, "toalha cintia");
  assert.equal(parsed.product.name, "Toalha Cíntia");
  assert.equal(parsed.product.category, "Toalhas");
  assert.equal(parsed.product.price, "13,80");
  assert.deepEqual(parsed.product.volumeDiscounts, [{ minQty: 1, maxQty: 49, unitPrice: "13,80" }, { minQty: 50, maxQty: 100, unitPrice: "12,90" }, { minQty: 100, maxQty: 1000, unitPrice: "10,50" }]);
  assert.equal(parsed.product.description, "");
});

test("microfibra identifica cores sortidas e deixa a descrição para depois", () => {
  const parsed = parseProductText(`PANO DE MICROFIBRA
1 a 49 unidades: R$ 4,55 cada.
50 a 99 unidades: R$ 3,64 cada.
100 a 1000 unidades: R$ 2,92 cada.
CARACTERÍSTICAS
Composição declarada: 100% poliéster.
Cores: sortidas, enviadas conforme disponibilidade.
Cores observadas nas fotos (descrição visual): salmão, branco, verde.
Benefícios anunciados: toque macio.`, "pano microfibra");
  assert.equal(parsed.assorted, true);
  assert.deepEqual(parsed.product.colors, []);
  assert.equal(parsed.variation, "assorted-colors");
  assert.equal(parsed.product.description, "");
  assert.equal(parsed.product.qty, 0);
  assert.deepEqual(parsed.product.sizes, []);
});

test("estampas sortidas não viram opções de cor por causa dos nomes das fotos", () => {
  const parsed = parseProductText(`PANO DE COPA DE NATAL
1 a 49 unidades: R$ 6,00 cada.
50 a 99 unidades: R$ 4,80 cada.
100 a 1000 unidades: R$ 3,84 cada.
CARACTERÍSTICAS
Tipo: pano de copa atoalhado com estampa natalina.
Cores e estampas: sortidas, enviadas conforme disponibilidade; não é possível escolher as cores ou estampas.
Motivos observados: Papai Noel, bonecos de neve, árvores e elementos natalinos.`, "pano de copa natal");
  assert.equal(parsed.variation, "assorted-prints");
  assert.equal(parsed.assorted, true);
  assert.deepEqual(parsed.product.colors, []);
  assert.equal(parsed.product.description, "");
  assert.deepEqual(parsed.product.volumeDiscounts, [{minQty:1,maxQty:49,unitPrice:"6,00"},{minQty:50,maxQty:99,unitPrice:"4,80"},{minQty:100,maxQty:1000,unitPrice:"3,84"}]);
});

test("estampas sem condição de venda definida ficam na galeria para revisão", () => {
  const parsed = parseProductText("PANO ESTAMPADO\nCARACTERÍSTICAS\nTipo: pano com estampa floral.", "pano estampado");
  assert.equal(parsed.variation, "gallery");
  assert.ok(parsed.warnings.some(warning => warning.includes("estampas")));
});

test("Luxo mantém preços por unidade sem inventar preços para kits", () => {
  const parsed = parseProductText(`TOALHA LUXO
1 a 49 unidades: R$ 16,50 cada.
50 a 99 unidades: R$ 15,12 cada.
100 a 1000 unidades: R$ 14,25 cada.
CARACTERÍSTICAS
Medidas: 80 cm de largura x 1,45 m de comprimento.
Há uma arte de kit com 5 toalhas e outra de kit com 2 toalhas, sem preço específico para os kits.`, "toalha luxo");
  assert.equal(parsed.product.price, "16,50");
  assert.deepEqual(parsed.product.volumeDiscounts.map(t => t.unitPrice), ["16,50", "15,12", "14,25"]);
  assert.doesNotMatch(parsed.product.description, /arte|kit/i);
});

test("cores compostas têm precedência e nomes não reconhecidos não são inventados", () => {
  assert.equal(colorFromFilename("toalha-luxo-verde-agua.png").name, "Verde-água");
  assert.equal(colorFromFilename("toalha-luxo-azul-claro.png").name, "Azul-claro");
  assert.equal(colorFromFilename("toalha-cintia-lilas.png").name, "Lilás");
  assert.equal(colorFromFilename("foto-001.png"), undefined);
});

test("ausência de preço exige revisão em vez de inventar valor", () => {
  const parsed = parseProductText("PRODUTO NOVO\nCARACTERÍSTICAS\nMedidas: 40 x 60 cm.", "produto");
  assert.equal(parsed.product.price, "");
  assert.ok(parsed.warnings.some(warning => warning.includes("Preço não identificado")));
});
