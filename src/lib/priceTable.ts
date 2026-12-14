import type { Product } from './types';

type PriceTable = Pick<Product, 'price' | 'volumeDiscounts' | 'preparedData' | 'minimumOrderQuantity'>;
export function requiresPriceTable(product: PriceTable): boolean {
  return Boolean(product.preparedData) || Boolean(product.volumeDiscounts?.some(tier => tier?.maxQty !== undefined));
}

/** Explicit tables must cover quantities from the product minimum with no gaps or overlap. */
export function priceTableError(product: PriceTable, required = requiresPriceTable(product)): string | null {
  const minimum = product.minimumOrderQuantity ?? 1;
  if (!Number.isSafeInteger(minimum) || minimum < 1) return 'Informe um mínimo inteiro positivo.';
  if (!required) return null;
  const tiers = product.volumeDiscounts;
  if (!Array.isArray(tiers) || !tiers.length) return 'Mantenha a faixa inicial desde o mínimo cadastrado e pelo menos uma faixa de preço.';
  for (let i = 0; i < tiers.length; i++) {
    const tier = tiers[i];
    if (!tier || typeof tier !== 'object') return 'Tabela de preços inválida.';
    if (!Number.isSafeInteger(tier.minQty) || tier.minQty < 1 || (i === 0 && tier.minQty !== minimum)
      || (tier.maxQty !== undefined && (!Number.isSafeInteger(tier.maxQty) || tier.maxQty < tier.minQty))) return 'Confira os limites das faixas; a primeira precisa começar no mínimo cadastrado.';
    const price = i === 0 ? product.price : tier.unitPrice;
    if (typeof price !== 'string' || !/^\d{1,8}([,.]\d{1,2})?$/.test(price.trim()) || Number(price.replace(',', '.')) <= 0) return 'Preencha preços positivos e válidos em todas as faixas.';
    if (i > 0 && (tiers[i - 1].maxQty === undefined || tier.minQty !== tiers[i - 1].maxQty! + 1)) return 'As faixas precisam ser contínuas, em ordem e sem sobreposição. Confira os limites inicial e final.';
  }
  return null;
}
