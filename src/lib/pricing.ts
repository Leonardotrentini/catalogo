import type { CartItem, Product, VolumeDiscount } from "./types";
import { formatMoney, parsePrice } from "./utils";
import { priceTableError, requiresPriceTable } from './priceTable';

type RawVolumeDiscount = Partial<VolumeDiscount> & { percent?: number };

export function normalizeVolumeDiscounts(raw: unknown, basePrice?: string): VolumeDiscount[] {
  if (!Array.isArray(raw)) return [];
  const base = basePrice ? parsePrice(basePrice) : 0;

  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as RawVolumeDiscount;
      const minQty = Number(row.minQty);
      if (!Number.isFinite(minQty) || minQty < 1) return null;

      let unitPrice: string | null = null;
      if (row.unitPrice != null && String(row.unitPrice).trim() !== "") {
        const parsed = parsePrice(String(row.unitPrice));
        if (parsed > 0) unitPrice = formatMoney(parsed);
      } else if (row.percent != null && base > 0) {
        const percent = Number(row.percent);
        if (Number.isFinite(percent) && percent > 0 && percent <= 100) {
          unitPrice = formatMoney(base * (1 - percent / 100));
        }
      }

      if (!unitPrice) return null;
      const maxQty = row.maxQty == null ? undefined : Number(row.maxQty);
      if (maxQty !== undefined && (!Number.isInteger(maxQty) || maxQty < minQty)) return null;
      return { minQty: Math.floor(minQty), unitPrice, ...(maxQty === undefined ? {} : { maxQty }) };
    })
    .filter(Boolean)
    .sort((a, b) => a!.minQty - b!.minQty) as VolumeDiscount[];
}

function kitTotal(product: Pick<Product,"preparedData">, qty:number) {
  const option=product.preparedData?.kit?.options.find(o=>o.qty===qty);
  if(!option) throw new RangeError("Quantidade de kits sem preço");
  return parsePrice(option.total);
}

export function pricingQuantity(product: Pick<Product,"id"|"preparedData">, cart: CartItem[]) {
  return product.preparedData?.kit ? productQtyInCart(cart,product.id) : cartTotalPieces(cart);
}

export function unitPriceForQty(
  product: Pick<Product, "price" | "volumeDiscounts" | "preparedData">,
  qty: number,
): number {
  const kit=product.preparedData?.kit;
  if (kit) return kitTotal(product,qty)/Math.max(qty,1);
  const base = parsePrice(product.price);
  const tiers = normalizeVolumeDiscounts(product.volumeDiscounts, product.price);
  if (qty <= 0 || tiers.length === 0) return base;

  let applied = base;
  for (const tier of tiers) {
    if (qty >= tier.minQty && (tier.maxQty === undefined || qty <= tier.maxQty)) applied = parsePrice(tier.unitPrice);
  }
  return applied;
}

/** Imported price tables are explicit: do not finalize unquoted quantities. */
export function hasConfirmedPriceForQty(product: Pick<Product, "price" | "volumeDiscounts" | "preparedData">, qty: number): boolean {
  if (!requiresPriceTable(product)) return true;
  if (priceTableError(product)) return false;
  if (product.preparedData?.kit) return product.preparedData.kit.options.some(o=>o.qty===qty);
  return normalizeVolumeDiscounts(product.volumeDiscounts, product.price)
    .some(tier => qty >= tier.minQty && (tier.maxQty === undefined || qty <= tier.maxQty));
}

export function lineTotalForProduct(
  product: Pick<Product, "price" | "volumeDiscounts" | "preparedData">,
  qty: number,
): number {
  if(product.preparedData?.kit) return kitTotal(product,qty);
  return unitPriceForQty(product, qty) * qty;
}

export function lowestTierUnitPrice(product: Pick<Product, "price" | "volumeDiscounts" | "preparedData">): number | null {
  const tiers = normalizeVolumeDiscounts(product.volumeDiscounts, product.price);
  if (tiers.length === 0) return null;
  return Math.min(...tiers.map((tier) => parsePrice(tier.unitPrice)));
}

export function hasVolumePricing(product: Pick<Product, "price" | "volumeDiscounts" | "preparedData">): boolean {
  return normalizeVolumeDiscounts(product.volumeDiscounts, product.price).length > 0;
}

export function productQtyInCart(cart: CartItem[], productId: number): number {
  return cart.reduce((sum, item) => (item.productId === productId ? sum + item.qty : sum), 0);
}

export function minimumOrderShortfall(product: Pick<Product, "id" | "minimumOrderQuantity">, cart: CartItem[], pending = 0): number {
  return Math.max(0, (product.minimumOrderQuantity ?? 1) - productQtyInCart(cart, product.id) - pending);
}

export function cartTotalPieces(cart: CartItem[]): number {
  return cart.reduce((sum, item) => sum + item.qty, 0);
}

export function cartLineRegisteredTotal(item: CartItem): number {
  return parsePrice(item.price) * item.qty;
}

export function cartLineDiscountedTotal(
  item: CartItem,
  cart: CartItem[],
  product: Pick<Product, "price" | "volumeDiscounts" | "preparedData" | "id">,
): number {
  return cartLineSubtotal(item, cart, product);
}

export function cartLineSavings(
  item: CartItem,
  cart: CartItem[],
  product: Pick<Product, "price" | "volumeDiscounts" | "preparedData" | "id">,
): number {
  return Math.max(0, cartLineRegisteredTotal(item) - cartLineDiscountedTotal(item, cart, product));
}

export function cartRegisteredGrandTotal(cart: CartItem[]): number {
  return cart.reduce((sum, item) => sum + cartLineRegisteredTotal(item), 0);
}

export function cartTotalSavings(cart: CartItem[], products: Product[]): number {
  return Math.max(0, cartRegisteredGrandTotal(cart) - cartGrandTotal(cart, products));
}

export function cartLineSubtotal(
  item: CartItem,
  cart: CartItem[],
  product: Pick<Product, "price" | "volumeDiscounts" | "preparedData" | "id">,
): number {
  if(product.preparedData?.kit) {
    const count=productQtyInCart(cart,product.id);
    if (!hasConfirmedPriceForQty(product,count)) return 0;
    return kitTotal(product,count)*item.qty/count;
  }
  const unit = unitPriceForQty(product, cartTotalPieces(cart));
  return unit * item.qty;
}

export function cartGrandTotal(cart: CartItem[], products: Product[]): number {
  const counted=new Set<number>();
  let total = 0;
  for (const item of cart) {
    const product = products.find((p) => p.id === item.productId);
    if(product?.preparedData?.kit) {
      if(counted.has(product.id)) continue;
      counted.add(product.id);
      const qty=productQtyInCart(cart,product.id);
      if(hasConfirmedPriceForQty(product,qty)) total+=kitTotal(product,qty);
    } else total+=product ? cartLineSubtotal(item,cart,product) : parsePrice(item.price)*item.qty;
  }
  return total;
}
