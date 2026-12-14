import type { VolumeDiscount } from "./types";

/** Display the base price as the first range without changing discount calculation. */
export function quantityPriceRanges(basePrice: string, discounts: VolumeDiscount[], minimum = 1) {
  const prices = new Map<number, VolumeDiscount>([[minimum, { minQty: minimum, unitPrice: basePrice }]]);
  for (const tier of discounts) {
    if (Number.isInteger(tier.minQty) && tier.minQty >= minimum) prices.set(tier.minQty, tier);
  }
  const tiers = [...prices].sort(([a], [b]) => a - b);
  return tiers.map(([minQty, tier], index) => {
    const unitPrice = tier.unitPrice;
    const inferredMax = tiers[index + 1]?.[0] ? tiers[index + 1][0] - 1 : undefined;
    const maxQty = tier.maxQty === undefined ? inferredMax : inferredMax === undefined ? tier.maxQty : Math.min(tier.maxQty, inferredMax);
    return { minQty, maxQty, unitPrice, label: maxQty === minQty ? `${minQty} unidade`
      : maxQty !== undefined ? `${minQty} a ${maxQty} unidades`
      : minQty === 1 ? "A partir de 1 unidade" : `${minQty} ou mais unidades` };
  });
}
