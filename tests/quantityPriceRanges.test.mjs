import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=fs.readFileSync(new URL('../src/lib/quantityPriceRanges.ts',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {quantityPriceRanges}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('mostra também o preço normal de 1 a 49 unidades',()=>{
 const discounts=[{minQty:50,unitPrice:'4,80'},{minQty:100,unitPrice:'3,84'}];
 const rows=quantityPriceRanges('6,00',discounts);
 assert.deepEqual(rows.map(row=>[row.label,row.unitPrice]),[['1 a 49 unidades','6,00'],['50 a 99 unidades','4,80'],['100 ou mais unidades','3,84']]);
 for(const [qty,expected] of [[1,'6,00'],[49,'6,00'],[50,'4,80'],[99,'4,80'],[100,'3,84']]){
  assert.equal(rows.find(row=>qty>=row.minQty&&(row.maxQty===undefined||qty<=row.maxQty)).unitPrice,expected);
 }
 assert.deepEqual(discounts,[{minQty:50,unitPrice:'4,80'},{minQty:100,unitPrice:'3,84'}]);
});
test('sem descontos mantém a venda desde uma unidade',()=>{
 assert.deepEqual(quantityPriceRanges('6,00',[]).map(row=>row.label),['A partir de 1 unidade']);
});
test('faixa iniciada em uma unidade não duplica o preço inicial',()=>{
 assert.equal(quantityPriceRanges('6,00',[{minQty:1,unitPrice:'5,00'}]).length,1);
 assert.equal(quantityPriceRanges('6,00',[{minQty:1,unitPrice:'5,00'}])[0].unitPrice,'5,00');
});
