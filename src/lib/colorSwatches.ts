import type { Product } from "./types";

const tones = new Map([
  ["preto", "#1a1a1a"], ["branco", "#f5f5f5"], ["bege", "#d4c5a9"], ["marrom", "#78350f"],
  ["azul marinho", "#142044"], ["marinho", "#1a2744"], ["azul", "#2563eb"], ["azul claro", "#93c5fd"],
  ["azul petroleo", "#165666"], ["azul royal", "#2443bb"], ["rosa bebe", "#f2bfcb"], ["rosa", "#ec4899"],
  ["chumbo", "#4d4d50"], ["cinza", "#888888"], ["cinza claro", "#d1d5db"], ["vermelho", "#dc2626"],
  ["verde", "#16a34a"], ["verde agua", "#5cc9ba"], ["verde militar", "#50593a"], ["vinho", "#661a2e"],
  ["off", "#f0ede5"], ["off white", "#f4f1e8"], ["areia", "#dbcbb3"], ["terracota", "#bb6247"],
  ["lilas", "#c4a0e5"], ["roxo", "#7c3aed"], ["amarelo", "#eab308"], ["laranja", "#ea580c"],
  ["bordo", "#7f1d1d"], ["caqui", "#a3926b"], ["caramelo", "#b8860b"], ["nude", "#deb8a1"]
]);
export function suggestedTone(name: string) {
  const key = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/[-\s]+/g, " ");
  return tones.get(key);
}

export function importedColorName(product: Pick<Product, "preparedData">, key: string) {
  const data = product.preparedData;
  if (data?.variantMode !== "colors") return;
  return data.colors.find(name => confirmedColor(name).hex === key);
}

export function displayTone(product: Pick<Product, "preparedData" | "colorSwatches">, key: string) {
  const manual = product.colorSwatches?.[key];
  if (manual && /^#[0-9a-f]{6}$/i.test(manual)) return manual;
  return suggestedTone(importedColorName(product, key) ?? "") ?? key;
}

// Preserve the original keys used by images, stock and stored carts.
const swatches: Record<string, string> = { "lilás": "#c4a0e5", rosa: "#ec4899", vermelho: "#dc2626", cinza: "#888888", verde: "#16a34a", "verde-água": "#5cc9ba", branco: "#f5f5f5", "azul-claro": "#93c5fd", "cinza-claro": "#d1d5db", off: "#f0ede5" };
export function confirmedColor(name: string) {
  let hash = 0; for (const char of name) hash = ((hash * 31) + char.charCodeAt(0)) >>> 0;
  return { name, hex: swatches[name.toLocaleLowerCase("pt-BR")] ?? `#${((hash & 0x7f7f7f) | 0x606060).toString(16).padStart(6, "0")}` };
}
