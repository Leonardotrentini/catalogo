import type { Product, ProductColorEntry, VolumeDiscount } from "./types";

export type ImportDraft = Omit<Product, "id">;
export type ImportVariation = "colors" | "assorted-colors" | "assorted-prints" | "gallery";
export type ParsedProduct = {
  product: ImportDraft;
  assorted: boolean;
  variation: ImportVariation;
  warnings: string[];
};

export function importKey(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const photoColors: ProductColorEntry[] = [
  { name: "Verde-água", hex: "#5cc9ba" },
  { name: "Azul-claro", hex: "#93c5fd" },
  { name: "Vinho", hex: "#7f1d1d" },
  { name: "Lilás", hex: "#c4a0e5" },
  { name: "Salmão", hex: "#fa8072" },
  { name: "Branco", hex: "#f5f5f5" },
  { name: "Cinza", hex: "#888888" },
  { name: "Azul", hex: "#2563eb" },
  { name: "Vermelho", hex: "#dc2626" },
  { name: "Verde", hex: "#16a34a" },
  { name: "Rosa", hex: "#ec4899" },
  { name: "Preto", hex: "#1a1a1a" },
];

/** Color names come from filenames, never from guessing the fabric color. */
export function colorFromFilename(filename: string): ProductColorEntry | undefined {
  const key = importKey(filename.replace(/\.[^.]+$/, ""));
  return photoColors.find(color => key.endsWith(` ${importKey(color.name)}`));
}

function displayName(value: string): string {
  return value.toLocaleLowerCase("pt-BR").replace(/(^|\s)\p{L}/gu, letter => letter.toLocaleUpperCase("pt-BR"))
    .replace(/\b(De|Da|Do|E)\b/g, word => word.toLowerCase());
}

/** First version supports labeled Portuguese TXT files and unit-price tables. */
export function parseProductText(text: string, folderName: string): ParsedProduct {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const name = displayName(lines[0] || folderName);
  const tiers: VolumeDiscount[] = [];
  for (const line of lines) {
    const match = line.match(/^(\d+)\s+a\s+(\d+)\s+unidades?\s*:\s*R\$\s*([\d.]+,\d{2})/i);
    if (match) tiers.push({ minQty: Number(match[1]), maxQty: Number(match[2]), unitPrice: match[3] });
  }
  tiers.sort((a, b) => a.minQty - b.minQty);
  const assortmentLines = lines.filter(line => /^(cores|estampas|padroes|padrões|variacoes|variações)\b/i.test(line));
  const assorted = assortmentLines.some(line => /sortid[oa]s?|n[aã]o [ée] poss[ií]vel escolher|sem escolha/i.test(line));
  const hasPrints = lines.some(line => /^(tipo|estampas|cores e estampas|motivos)\b/i.test(line) && /estampa|motivos/i.test(line));
  const variation: ImportVariation = hasPrints ? (assorted ? "assorted-prints" : "gallery")
    : assorted ? "assorted-colors" : "colors";
  const warnings: string[] = [];
  if (!tiers.length) warnings.push("Preço não identificado. Preencha antes de importar.");
  if (tiers.length && tiers[0].minQty !== 1) warnings.push("Confira o preço inicial: a tabela começa acima de uma unidade.");
  if (hasPrints && !assorted) warnings.push("Produto com estampas: fotos mantidas na galeria. Confira se as estampas são sortidas ou precisam de cadastro individual.");
  const category = importKey(name).includes("toalha") ? "Toalhas"
    : importKey(name).includes("pano") ? "Limpeza" : "Importados";
  return {
    assorted,
    variation,
    warnings,
    product: {
      name, category, price: tiers[0]?.unitPrice ?? "", qty: 0,
      sizes: [], colors: [], images: [], videos: [], coverType: "image",
      // Source notes stay in the TXT; commercial copy is a separate editorial step.
      description: "", volumeDiscounts: tiers,
    },
  };
}
